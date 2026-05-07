# 02 — Convex actions and helpers

Files to add under `NEOS_Memory/convex/`. Together with `01-schema-migration.md` these complete the runtime contract Neural Chat depends on.

---

## 2.1 `convex/chat/writeEvent.ts` (mutation)

```ts
import { v } from "convex/values";
import { mutation } from "../_generated/server";

export const writeEvent = mutation({
  args: {
    tenantId: v.string(),
    userId: v.string(),
    sessionId: v.string(),
    channel: v.string(),
    direction: v.union(v.literal("inbound"), v.literal("outbound")),
    contentText: v.string(),
    intentLabel: v.optional(v.string()),
    parentEventId: v.optional(v.id("chat_events")),
    externalId: v.optional(v.string()),
    traceId: v.string(),
  },
  handler: async (ctx, args) => {
    const palace = await ctx.db
      .query("palaces")
      .withIndex("by_client", (q) => q.eq("clientId", args.tenantId))
      .first();
    if (!palace) throw new Error(`No palace for tenant ${args.tenantId}`);

    const eventId = await ctx.db.insert("chat_events", {
      ...args,
      palaceId: palace._id,
      createdAt: Date.now(),
    });
    const event = await ctx.db.get(eventId);
    return {
      eventId,
      createdAt: event!.createdAt,
      ...args,
    };
  },
});
```

---

## 2.2 `convex/serving/assembleUserContext.ts` (action)

```ts
import { v } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";

export const assembleUserContext = action({
  args: {
    tenantId: v.string(),
    userId: v.string(),
    query: v.string(),
    sessionId: v.string(),
    maxTokens: v.optional(v.number()),
    traceId: v.string(),
  },
  handler: async (ctx, args) => {
    const maxTokens = args.maxTokens ?? 5000;

    // 1. Resolve palace
    const palace = await ctx.runQuery(api.palace.getPalaceByClient, {
      clientId: args.tenantId,
    });
    if (!palace) throw new Error(`No palace for tenant ${args.tenantId}`);

    // 2. Read last 24h chat_events for this user+session — Neural-Chat L0
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const recent: Array<{ direction: string; contentText: string; createdAt: number }> =
      await ctx.runQuery(internal.chat.recentForSession, {
        userId: args.userId,
        sessionId: args.sessionId,
        since,
      });

    const chatL0Lines = recent
      .slice(-10)
      .map((r) => `[${new Date(r.createdAt).toISOString()}] ${r.direction}: ${r.contentText.slice(0, 200)}`);

    // 3. Resolve neopId for ACL
    const neopId = `neural_chat.${args.userId}`;

    // 4. Reuse existing assembleContext for L0 palace + L1 + L2 search
    const palaceL0L1L2 = await ctx.runAction(api.serving.assemble.assembleContext, {
      palaceId: palace._id,
      query: args.query,
      neopId,
      maxTokens: Math.max(1000, maxTokens - chatL0Lines.join("\n").length / 4),
    });

    // 5. Compose
    const text = [
      "## Palace identity",
      palaceL0L1L2.context,
      "",
      "## Recent conversation (last 24h, this session)",
      chatL0Lines.length ? chatL0Lines.join("\n") : "(no recent turns)",
    ].join("\n");

    return {
      text,
      tokenEstimate: Math.ceil(text.length / 4),
      searchConfidence: palaceL0L1L2.searchConfidence,
      resultCount: palaceL0L1L2.resultCount,
      paletteL0Tokens: 50,
      paletteL1Tokens: 120,
      chatL0Turns: recent.length,
      paletteL2Hits: palaceL0L1L2.resultCount,
    };
  },
});
```

Required helper:

```ts
// convex/chat/queries.ts (internal)
import { v } from "convex/values";
import { internalQuery } from "../_generated/server";

export const recentForSession = internalQuery({
  args: {
    userId: v.string(),
    sessionId: v.string(),
    since: v.number(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("chat_events")
      .withIndex("by_user_session", (q) =>
        q.eq("userId", args.userId).eq("sessionId", args.sessionId).gte("createdAt", args.since),
      )
      .collect();
  },
});
```

---

## 2.3 `convex/actions/propose.ts` (action)

```ts
import { v } from "convex/values";
import { action, mutation } from "../_generated/server";
import { api, internal } from "../_generated/api";

export const propose = action({
  args: {
    tenantId: v.string(),
    userId: v.string(),
    proposer: v.object({
      kind: v.union(v.literal("orchestrator"), v.literal("neop")),
      instanceId: v.string(),
    }),
    action: v.object({
      kind: v.union(
        v.literal("send_email"),
        v.literal("send_whatsapp"),
        v.literal("modify_calendar"),
        v.literal("post_matrix"),
      ),
      target: v.string(),
      payload: v.any(),
      estimatedCost: v.optional(v.number()),
      reason: v.optional(v.string()),
    }),
    ttlSec: v.optional(v.number()),
    traceId: v.string(),
  },
  handler: async (ctx, args) => {
    const ttl = args.ttlSec ?? 300;
    const palace = await ctx.runQuery(api.palace.getPalaceByClient, {
      clientId: args.tenantId,
    });
    if (!palace) throw new Error(`No palace for tenant ${args.tenantId}`);

    // Resolve user_preferences proactivity tier
    const prefs = await ctx.runQuery(internal.userPreferences.getByUser, {
      userId: args.userId,
    });
    const tier: "auto" | "confirm" | "silent_only" =
      prefs?.proactivityTiers?.[args.action.kind] ?? "confirm";

    if (tier === "silent_only") {
      return {
        proposedActionId: "",
        expiresAt: 0,
        status: "rejected_by_policy",
      };
    }

    const result = await ctx.runMutation(internal.actions.createProposal, {
      palaceId: palace._id,
      tenantId: args.tenantId,
      userId: args.userId,
      proposerKind: args.proposer.kind,
      proposerInstanceId: args.proposer.instanceId,
      actionKind: args.action.kind,
      target: args.action.target,
      payload: args.action.payload,
      estimatedCost: args.action.estimatedCost ?? 0,
      reason: args.action.reason,
      ttlSec: ttl,
      traceId: args.traceId,
      autoApprove: tier === "auto",
    });

    return result;
  },
});
```

Internal helpers:

```ts
// convex/actions/internal.ts
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { nanoid } from "../lib/nanoid";

export const createProposal = internalMutation({
  args: {
    palaceId: v.id("palaces"),
    tenantId: v.string(),
    userId: v.string(),
    proposerKind: v.union(v.literal("orchestrator"), v.literal("neop")),
    proposerInstanceId: v.string(),
    actionKind: v.union(
      v.literal("send_email"),
      v.literal("send_whatsapp"),
      v.literal("modify_calendar"),
      v.literal("post_matrix"),
    ),
    target: v.string(),
    payload: v.any(),
    estimatedCost: v.number(),
    reason: v.optional(v.string()),
    ttlSec: v.number(),
    traceId: v.string(),
    autoApprove: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const expiresAt = now + args.ttlSec * 1000;
    const proposedActionId = await ctx.db.insert("proposed_actions", {
      palaceId: args.palaceId,
      tenantId: args.tenantId,
      userId: args.userId,
      proposerKind: args.proposerKind,
      proposerInstanceId: args.proposerInstanceId,
      actionKind: args.actionKind,
      target: args.target,
      payload: args.payload,
      estimatedCost: args.estimatedCost,
      reason: args.reason,
      status: args.autoApprove ? "approved" : "pending",
      expiresAt,
      createdAt: now,
      approvedAt: args.autoApprove ? now : undefined,
      traceId: args.traceId,
    });

    let approvalToken: string | undefined;
    if (args.autoApprove) {
      const tokenId = `tok_${nanoid(24)}`;
      const tokRow = await ctx.db.insert("approval_tokens", {
        tokenId,
        palaceId: args.palaceId,
        tenantId: args.tenantId,
        userId: args.userId,
        proposedActionId,
        issuedAt: now,
        expiresAt,
        traceId: args.traceId,
      });
      await ctx.db.patch(proposedActionId, { approvalTokenId: tokRow });
      approvalToken = tokenId;
    }

    return {
      proposedActionId,
      expiresAt,
      status: args.autoApprove ? "auto_approved" : "pending",
      approvalToken,
    };
  },
});
```

---

## 2.4 `convex/actions/consumeToken.ts` (mutation)

Atomic consume-and-return.

```ts
import { v } from "convex/values";
import { mutation } from "../_generated/server";

export const consume = mutation({
  args: {
    tokenId: v.string(),
    executorId: v.string(),
    traceId: v.string(),
  },
  handler: async (ctx, args) => {
    const token = await ctx.db
      .query("approval_tokens")
      .withIndex("by_token", (q) => q.eq("tokenId", args.tokenId))
      .first();
    if (!token) throw new Error("approval_token_invalid: missing");
    if (token.consumedAt) throw new Error("approval_token_invalid: consumed");
    if (token.expiresAt <= Date.now()) throw new Error("approval_token_invalid: expired");

    await ctx.db.patch(token._id, {
      consumedAt: Date.now(),
      consumedBy: args.executorId,
    });

    const proposal = await ctx.db.get(token.proposedActionId);
    if (!proposal) throw new Error("approval_token_invalid: orphan");

    await ctx.db.patch(proposal._id, {
      status: "consumed",
      consumedAt: Date.now(),
    });

    return {
      proposedActionId: proposal._id,
      userId: proposal.userId,
      tenantId: proposal.tenantId,
      action: {
        kind: proposal.actionKind,
        target: proposal.target,
        payload: proposal.payload,
        estimatedCost: proposal.estimatedCost,
        reason: proposal.reason,
      },
    };
  },
});
```

---

## 2.5 ACL wildcard wing match

Edit `convex/access/enforce.ts`. Where contentAccess is checked, add wildcard handling:

```ts
function matchWingPattern(pattern: string, wing: string): boolean {
  if (pattern === wing) return true;
  if (pattern.endsWith("*")) {
    return wing.startsWith(pattern.slice(0, -1));
  }
  return false;
}

// In the existing checkContentAccess function, replace:
//    const wingPerm = contentAccess[wing];
// with:
//    const wingPerm =
//      contentAccess[wing] ??
//      Object.entries(contentAccess).find(([p]) => matchWingPattern(p, wing))?.[1];
```

That allows `contentAccess["user_*"]` to apply to any wing prefixed `user_`.

---

## 2.6 Per-user provisioning script

`NEOS_Memory/scripts/provisionUser.ts`:

```ts
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";

const HALLS = [
  "identities", "preferences", "communications",
  "calendar", "tasks", "decisions", "conversations",
] as const;

async function main() {
  const [, , empId, displayName] = process.argv;
  if (!empId) {
    console.error("Usage: provisionUser.ts <emp_id> [display_name]");
    process.exit(1);
  }
  const client = new ConvexHttpClient(process.env.CONVEX_URL!);
  client.setAuth(process.env.CONVEX_SERVICE_TOKEN!);

  const palace = await client.query(api.palace.getPalaceByClient, {
    clientId: process.env.PALACE_TENANT_ID ?? "neuraledge",
  });
  if (!palace) throw new Error("no palace for tenant");

  const wingId = await client.mutation(api.palace.createWing, {
    palaceId: palace._id,
    name: `user_${empId}`,
    description: `Private wing for ${displayName ?? empId}`,
    sortOrder: 100,
  });
  // patch ownerType/ownerId via internal mutation
  await client.mutation(api.palace.patchWingOwner, {
    wingId,
    ownerType: "user",
    ownerId: empId,
  });

  for (const hallType of HALLS) {
    await client.mutation(api.palace.createHall, {
      wingId,
      palaceId: palace._id,
      type: hallType,
    });
  }

  await client.mutation(api.access.upsertNeopPermissions, {
    palaceId: palace._id,
    neopId: `neural_chat.${empId}`,
    parentNeopId: "neural_chat",
    runtimeOps: ["recall", "remember", "audit"],
    contentAccess: JSON.stringify({
      [`user_${empId}`]: { read: "*", write: "*" },
      "company_platform": { read: "*", write: [] },
      "company_team": { read: ["facts", "preferences"], write: [] },
    }),
  });

  await client.mutation(api.userPreferences.upsert, {
    palaceId: palace._id,
    tenantId: process.env.PALACE_TENANT_ID ?? "neuraledge",
    userId: empId,
    proactivityTiers: {
      send_email: "confirm",
      send_whatsapp: "confirm",
      modify_calendar: "confirm",
      post_matrix: "confirm",
    },
    alwaysAllowRules: [],
    morningBriefTime: "07:00",
    eodRollupTime: "18:00",
    vipContacts: [],
    routines: [],
  });

  console.log(`Provisioned user_${empId}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
```

Run:

```bash
npx tsx scripts/provisionUser.ts ml "ML"
npx tsx scripts/provisionUser.ts mansi "Mansi"
npx tsx scripts/provisionUser.ts rahul "Rahul"
```

---

## Verification

After all the above is deployed:

```bash
# From NEOS_NeuralChat:
CONVEX_URL=... CONVEX_SERVICE_TOKEN=... pnpm dev
curl http://localhost:8080/health
# {"ok":true,"palace":{"ok":true,...},"skills":3}

curl -X POST http://localhost:8080/v1/web/turn \
  -H 'content-type: application/json' \
  -d '{"userId":"ml","tenantId":"neuraledge","content":{"type":"text","text":"hello"}}'
# {"text":"...","proposals":[],"intent":"chat",...}
```
