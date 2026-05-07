# 01 — Schema migration

Apply to `NEOS_Memory/convex/schema.ts`. All changes are **additive** — no existing tables or fields are removed or retyped. The 442 existing closets backfill `userId = null` (company-wing).

## 1.1 Extend `hallType` union

Find:

```ts
hallType: v.union(
  v.literal("decisions"),
  v.literal("facts"),
  v.literal("conversations"),
  v.literal("lessons"),
  v.literal("preferences"),
  v.literal("tasks"),
  v.literal("procedures"),
  v.literal("signals"),
  v.literal("identities"),
)
```

Add two literals:

```ts
v.literal("communications"),
v.literal("calendar"),
```

## 1.2 Add `closets.userId` and a per-user index

In the `closets` table definition, add to the field list:

```ts
userId: v.optional(v.string()),
```

Add a new index:

```ts
.index("by_user_palace", ["palaceId", "userId", "createdAt"])
```

Backfill: set `userId = null` for all existing 442 rows. (No migration needed — `optional` accepts undefined; existing rows simply won't have the field.)

## 1.3 Add `wings.ownerType` and `wings.ownerId`

```ts
ownerType: v.optional(v.union(v.literal("company"), v.literal("user"))),
ownerId: v.optional(v.string()),
```

Backfill: set `ownerType = "company"` for all 12 existing wings via a one-shot mutation:

```ts
// convex/migrations/0006_backfill_wing_owner.ts
import { internalMutation } from "../_generated/server";

export const run = internalMutation({
  handler: async (ctx) => {
    const wings = await ctx.db.query("wings").collect();
    for (const w of wings) {
      if (!w.ownerType) {
        await ctx.db.patch(w._id, { ownerType: "company" });
      }
    }
  },
});
```

Run via `npx convex run migrations/0006_backfill_wing_owner:run`.

## 1.4 New table: `chat_events`

```ts
chat_events: defineTable({
  palaceId: v.id("palaces"),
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
  createdAt: v.number(),
})
  .index("by_user_session", ["userId", "sessionId", "createdAt"])
  .index("by_user_recent", ["userId", "createdAt"])
  .index("by_trace", ["traceId"])
  .index("by_external", ["channel", "externalId"]),
```

## 1.5 New table: `proposed_actions`

```ts
proposed_actions: defineTable({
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
  status: v.union(
    v.literal("pending"),
    v.literal("approved"),
    v.literal("rejected"),
    v.literal("expired"),
    v.literal("consumed"),
  ),
  expiresAt: v.number(),
  createdAt: v.number(),
  approvedAt: v.optional(v.number()),
  rejectedAt: v.optional(v.number()),
  consumedAt: v.optional(v.number()),
  approvalTokenId: v.optional(v.id("approval_tokens")),
  traceId: v.string(),
})
  .index("by_user_status", ["userId", "status", "createdAt"])
  .index("by_status_expiry", ["status", "expiresAt"])
  .index("by_trace", ["traceId"]),
```

## 1.6 New table: `approval_tokens`

```ts
approval_tokens: defineTable({
  tokenId: v.string(),
  palaceId: v.id("palaces"),
  tenantId: v.string(),
  userId: v.string(),
  proposedActionId: v.id("proposed_actions"),
  issuedAt: v.number(),
  expiresAt: v.number(),
  consumedAt: v.optional(v.number()),
  consumedBy: v.optional(v.string()),
  traceId: v.string(),
})
  .index("by_token", ["tokenId"])
  .index("by_user", ["userId", "issuedAt"]),
```

## 1.7 New table: `user_preferences`

```ts
user_preferences: defineTable({
  palaceId: v.id("palaces"),
  tenantId: v.string(),
  userId: v.string(),
  proactivityTiers: v.any(), // { send_email: "confirm", send_whatsapp: "confirm", ... }
  alwaysAllowRules: v.array(v.any()),
  morningBriefTime: v.string(),
  eodRollupTime: v.string(),
  vipContacts: v.array(v.string()),
  routines: v.array(v.any()),
  updatedAt: v.number(),
})
  .index("by_user", ["userId"]),
```

## 1.8 New table: `user_credentials`

Encrypted at rest. The encryption key is per-tenant and held outside Convex (AWS KMS). Convex stores ciphertext only.

```ts
user_credentials: defineTable({
  palaceId: v.id("palaces"),
  tenantId: v.string(),
  userId: v.string(),
  service: v.union(
    v.literal("gmail"),
    v.literal("gcal"),
    v.literal("whatsapp"),
    v.literal("matrix"),
  ),
  ciphertext: v.string(), // KMS-encrypted token bundle
  metadata: v.any(),       // non-secret metadata, e.g. wa_phone, gcal_calendar_id
  expiresAt: v.optional(v.number()),
  updatedAt: v.number(),
})
  .index("by_user_service", ["userId", "service"]),
```

## 1.9 Extend `audit_events.op` enum

Add five new ops for action lifecycle:

```ts
v.literal("action_proposed"),
v.literal("action_approved"),
v.literal("action_rejected"),
v.literal("action_expired"),
v.literal("action_executed"),
```

## 1.10 Add `traceId` to `audit_events` and `query_log`

```ts
traceId: v.optional(v.string()),  // both tables
```

Index: `audit_events.by_palace_trace` on `["palaceId", "traceId"]`.

## Verification

After deploying, in Convex dashboard:

```ts
// All existing closets still queryable:
await ctx.db.query("closets").collect();  // 442 rows

// New tables empty:
await ctx.db.query("chat_events").collect();  // []
await ctx.db.query("proposed_actions").collect();  // []
await ctx.db.query("approval_tokens").collect();  // []
await ctx.db.query("user_preferences").collect();  // []
await ctx.db.query("user_credentials").collect();  // []
```

Run existing PALACE smoke + ACL test suite — must remain 100% green.
