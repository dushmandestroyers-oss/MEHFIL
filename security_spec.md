# Mehfil Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Owner-Only Catalog & Pricing**: Only verified restaurant owners (`isAdmin()`) may create, edit, or delete `restaurants`, `categories`, `foodItems`, `coupons`, or `deliveryPersons` (riders may only claim their own `uid` and toggle `isAvailable`).
2. **PII Isolation**: User emails, mobile numbers, and saved addresses reside in `users/{userId}/private/info` and are strictly readable/writable only by `userId` or `isAdmin()`.
3. **No Self-Promoted Roles**: A user creating `users/{userId}` must have `role == 'customer'` and cannot escalate to `'owner'` or `'delivery'`.
4. **Order Integrity & Atomic Line Items**: Customers may only create orders with `customerId == request.auth.uid`, `status == 'pending'`, and server-verified `request.time` timestamps (`createdAt == request.time`). Parent `orders/{orderId}` must reference an existing restaurant (`restaurants/mehfil`), and `payments/{paymentId}` / `orders/{orderId}/orderItems/{lineId}` must verify parent order existence atomically via `existsAfter` / `getAfter`.
5. **Tiered Workflow & Terminal State Locking**:
   - Customers may only cancel their own `'pending'` orders.
   - Assigned delivery riders may only transition `'ready' -> 'out_for_delivery'` and `'out_for_delivery' -> 'delivered'` (plus collecting COD payment) using `affectedKeys().hasOnly(...)`.
   - Terminal statuses (`'delivered'`, `'rejected'`, `'cancelled'`) lock non-admin updates permanently.
6. **Zero Query Delegation**: `allow list` on `orders`, `payments`, `deliveryPersons`, and `contactMessages` enforces `resource.data` predicates directly in rules.

## 2. Dirty Dozen Adversarial Payloads
1. **Privilege Escalation (User Role)**: Customer registers with `role: "owner"` in `users/{uid}` -> MUST BE DENIED.
2. **Shadow Field Injection (Order)**: Customer submits order with extra `ghostAdminOverride: true` key -> MUST BE DENIED.
3. **Price/Status Tampering on Create**: Customer creates order with `status: "delivered"` -> MUST BE DENIED.
4. **Client Timestamp Forgery**: Customer creates order with backdated `createdAt` (`!= request.time`) -> MUST BE DENIED.
5. **Identity Spoofing (Order)**: Customer A creates order with `customerId: "customer_B"` -> MUST BE DENIED.
6. **Unauthorized Menu Edit**: Customer attempts to set `price: 1` on `foodItems/dum-biryani` -> MUST BE DENIED.
7. **PII Blanket Read**: Customer A attempts `get` on `users/customer_B/private/info` -> MUST BE DENIED.
8. **Unassigned Rider Hijack**: Rider B attempts to update an order assigned to Rider A -> MUST BE DENIED.
9. **Rider Price Manipulation**: Assigned Rider attempts to update `totalAmount: 0` along with `status: "delivered"` -> MUST BE DENIED.
10. **Terminal State Re-opening**: Customer attempts to cancel an already `"delivered"` order -> MUST BE DENIED.
11. **ID Poisoning / Resource Exhaustion**: Client attempts write to `orders/` with 500-char invalid ID `bad!@#id...` -> MUST BE DENIED.
12. **Email Spoofing**: Unverified token (`email_verified: false`) matching owner email attempts admin write -> MUST BE DENIED.
