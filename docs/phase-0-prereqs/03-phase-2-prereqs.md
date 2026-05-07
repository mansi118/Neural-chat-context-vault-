# 03 — Phase 2 PALACE prereqs (proactivity)

These additions are needed in `NEOS_Memory` to make the Phase 2 proactive engine work against real PALACE. Until they land, `ConvexPalaceClient` will throw `PalaceUnavailable` on the four new methods (`listActiveUsers`, `getUserPreferences`, `getBriefingState`, `recordBriefingState`) and the orchestrator will keep falling back to `MockPalaceClient` for those calls.

## 3.1 `briefing_state` table

Add to `convex/schema.ts`:

```ts
briefing_state: defineTable({
  palaceId: v.id("palaces"),
  tenantId: v.string(),
  userId: v.string(),
  morningBriefSentOn: v.optional(v.string()),  // 'YYYY-MM-DD' user-local
  eodRollupSentOn: v.optional(v.string()),
  updatedAt: v.number(),
})
  .index("by_user", ["userId"]),
```

## 3.2 `userPreferences/queries.ts` — listActiveUsers + get

Extend the existing `convex/userPreferences/queries.ts`:

```ts
export const listActiveUsers = query({
  args: { tenantId: v.string() },
  handler: async (ctx, args) => {
    const palace = await ctx.db
      .query("palaces")
      .withIndex("by_client", (q) => q.eq("clientId", args.tenantId))
      .first();
    if (!palace) return [];
    const prefs = await ctx.db
      .query("user_preferences")
      .filter((q) => q.eq(q.field("palaceId"), palace._id))
      .collect();
    return prefs.map((p) => ({ userId: p.userId, tenantId: p.tenantId }));
  },
});
```

The existing `get(userId)` query already returns the full record — Neural Chat reads it directly.

## 3.3 `userPreferences/briefingState.ts` (new file)

```ts
import { v } from "convex/values";
import { mutation, query } from "../_generated/server.js";

export const get = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("briefing_state")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    return row ?? { userId: args.userId };
  },
});

export const record = mutation({
  args: {
    tenantId: v.string(),
    userId: v.string(),
    morningBriefSentOn: v.optional(v.string()),
    eodRollupSentOn: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const palace = await ctx.db
      .query("palaces")
      .withIndex("by_client", (q) => q.eq("clientId", args.tenantId))
      .first();
    if (!palace) throw new Error(`No palace for tenant ${args.tenantId}`);
    const existing = await ctx.db
      .query("briefing_state")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        morningBriefSentOn: args.morningBriefSentOn ?? existing.morningBriefSentOn,
        eodRollupSentOn: args.eodRollupSentOn ?? existing.eodRollupSentOn,
        updatedAt: now,
      });
      return;
    }
    await ctx.db.insert("briefing_state", {
      palaceId: palace._id,
      tenantId: args.tenantId,
      userId: args.userId,
      morningBriefSentOn: args.morningBriefSentOn,
      eodRollupSentOn: args.eodRollupSentOn,
      updatedAt: now,
    });
  },
});
```

## 3.4 Convex cron (replace Node-side heartbeat)

`convex/crons.ts`:

```ts
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api.js";

const crons = cronJobs();

crons.interval(
  "neural-chat-heartbeat",
  { minutes: 1 },
  internal.proactive.heartbeat.tick,
);

export default crons;
```

`convex/proactive/heartbeat.ts`:

```ts
import { internalAction } from "../_generated/server.js";
import { api } from "../_generated/api.js";

export const tick = internalAction({
  args: {},
  handler: async (ctx) => {
    const tenants = ["neuraledge"]; // hardcoded for SaaS dogfood; multi-tenant later
    for (const tenantId of tenants) {
      const users = await ctx.runQuery(api.userPreferences.queries.listActiveUsers, { tenantId });
      for (const user of users) {
        // Two patterns possible:
        //   a) Call NEOS_NeuralChat HTTP /v1/internal/tick?userId=... (orchestrator owns proactive logic)
        //   b) Run trigger logic inside Convex (split between repos — more work)
        // Pattern (a) is simpler and already implemented in NEOS_NeuralChat.
        await fetch(`${process.env.NEURAL_CHAT_URL}/v1/internal/tick`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-service-token": process.env.NEURAL_CHAT_SERVICE_TOKEN! },
          body: JSON.stringify({ userId: user.userId, tenantId: user.tenantId }),
        });
      }
    }
  },
});
```

Once this lands, set `HEARTBEAT_DISABLED=1` in NEOS_NeuralChat to disable the in-process heartbeat (Convex cron drives ticks instead).

## 3.5 Internal HTTP endpoint in NEOS_NeuralChat

Add to `src/adapters/web/routes.ts`:

```ts
app.post('/v1/internal/tick', async (c) => {
  const token = c.req.header('x-service-token');
  if (token !== process.env.SERVICE_TOKEN) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json();
  // Run engine.tick() but scoped to a single user.
  // For now engine.tick() walks all active users — extend to accept a userId arg.
  await deps.engine.tick();
  return c.json({ ok: true });
});
```

(The engine's `tick()` accepts no arguments today and walks all users. Extending it to take a `userId?` filter is ~5 lines and worth doing when this prereq lands so per-user ticks are O(1) instead of O(N).)

## Verification after deploy

```bash
# In NEOS_Memory:
npx convex deploy
npx tsx scripts/provisionUser.ts ml "ML"   # creates user_preferences row

# In NEOS_NeuralChat:
CONVEX_URL=... npm run dev
# /health should show heartbeat: true
# Wait until user's morningBriefTime ±5 min, observe a proposed_action row in PALACE.
```
