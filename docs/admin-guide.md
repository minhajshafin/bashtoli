# Store Owner & Staff Operations Manual

Welcome to the **Bashtoli Operations Manual**. This comprehensive guide provides step-by-step instructions for the store owner and staff to manage catalog products, variant inventory, order fulfillment, visual homepage merchandising, and handle operational emergencies.

> [!NOTE]
> **Operational Reference**:
> This document is the permanent operations manual for the Bashtoli platform.

---

## Table of Contents

1. [Access & Role Permissions](#1-access--role-permissions)
2. [Admin Dashboard Overview](#2-admin-dashboard-overview)
3. [Catalog & Inventory Management](#3-catalog--inventory-management)
4. [Order Fulfillment Workflow](#4-order-fulfillment-workflow)
5. [Homepage Visual Merchandising](#5-homepage-visual-merchandising)
6. [Staff & Security Administration](#6-staff--security-administration)
7. [Customer Suggestions](#7-customer-suggestions)
8. [Incident & Emergency Runbook](#8-incident--emergency-runbook)

---

## 1. Access & Role Permissions

The administrative panel is located at:
```
https://bashtoli.vercel.app/admin
```
*(or your custom domain `/admin` once configured; local development: `http://localhost:3000/admin`)*

### Role Differences

| Feature / Area | Staff | Admin (Store Owner) |
|---|:---:|:---:|
| View Dashboard Metrics (Orders, Revenue, Low-Stock) | ✅ | ✅ |
| Create, Edit & Deactivate Products | ✅ | ✅ |
| Manage Variant SKUs & Stock Quantities | ✅ | ✅ |
| Upload & Reorder Product Images | ✅ | ✅ |
| Fulfill Orders & Update Statuses (`pending` → `delivered`) | ✅ | ✅ |
| Cancel Orders & Trigger Automated Restocking | ✅ | ✅ |
| Customize Homepage Hero Carousel & Category Collage | ✅ | ✅ |
| Promote Existing Users to Staff & Demote Staff | ❌ | ✅ |
| Inspect Role Audit Log (`admin_audit_log` in Supabase) | ❌ | ✅ |

### Initial Admin Setup (Bootstrap)
The very first admin account is provisioned via the Supabase SQL Editor:
1. Sign up on the storefront with your owner email address.
2. Open **Supabase Dashboard → Authentication → Users** and copy your User UUID.
3. Open **SQL Editor**, open [`supabase/scripts/bootstrap-admin.sql`](../supabase/scripts/bootstrap-admin.sql), paste your UUID into `target_user_id`, and click **Run**.

---

## 2. Admin Dashboard Overview

When you log in to `/admin`, the main dashboard displays critical real-time operational indicators:

- **Today's Orders**: Total number of orders placed in the current 24-hour cycle.
- **Pending Queue**: Highlighted badge showing orders awaiting staff phone confirmation or preparation.
- **Revenue Snapshot**: Total gross sales for today's orders (COD value).
- **Low-Stock Alert**: Urgent indicator listing any active product variant at or below the persisted store-wide threshold (`0–100`, default: **5 units**; setting `0` disables alerts). Updating or resetting the threshold in **Admin** (`store_settings`) persists across sessions and automatically updates both Admin alerts and storefront `Only N left` badges. Clicking an item jumps directly to the product inventory editor.

---

## 3. Catalog & Inventory Management

Navigate to **Admin → Products** (`/admin/products`) to view your catalog.

### Adding a New Product (`/admin/products/new`)
1. **Basic Details**:
   - **Product Name**: e.g., *"Handcrafted Bamboo Serving Tray"*.
   - **Slug**: Auto-generated kebab-case identifier (e.g. `handcrafted-bamboo-serving-tray`).
   - **Categories**: Check zero, one, or multiple categories from the **Categories** checkbox list (or click **Clear all** to unassign). Assigned categories control storefront category filtering and badges.
   - **Base Price**: Reference retail price in Bangladeshi Taka (BDT).
   - **Description**: Rich details on materials, artisan origin, dimensions, and care instructions.
   - **Visibility**: Leave **Published** off (draft) while preparing details, or toggle **Published** on to make it visible on the storefront immediately.

2. **Uploading Product Images**:
   - Recommended dimensions: square or **4:5 portrait** (`600 × 800 px` or larger high-resolution asset).
   - File formats accepted: **JPEG, PNG, WebP** (max **5 MB** per file).
   - Drag and drop to reorder images. The **first image** serves as the primary storefront thumbnail.

3. **Defining Options & Variants**:
   - If the product comes in different versions (e.g., Sizes: *Medium*, *Large* or Finishes: *Natural Wood*, *Dark Polish*):
     - Click **Add Option** (e.g. "Finish").
     - Add the option values (e.g. "Natural Wood", "Dark Polish").
     - The variant table will automatically generate one row per combination.
   - For each variant row:
     - Assign a unique **SKU** (e.g. `BAM-TRY-NAT`).
     - Set the absolute **Price** (variants can have different prices).
     - Enter the current **Stock Quantity**.

4. **Saving**: Click **Create Product** (when creating) or **Save Changes** (when editing) in the sticky header.

### Deactivating or Deleting Products (Draft-First Rule)
- **Deactivate (Set Draft)**: Toggle **Status** off or use bulk **Set Draft**. Draft products are immediately hidden from the storefront and cannot be purchased, while historical orders remain intact.
- **Draft-First Delete Guard**: Active (published) products cannot be deleted directly. Clicking **Delete** on an active product (or in a bulk selection containing active products) prompts a **Change to Draft** confirmation that switches the active product(s) to Draft while keeping your selection intact so you can click **Delete** immediately afterward.
- **Historical Orders Protection**: Draft products with zero historical orders are permanently deleted along with their variants and storage images. Draft products referenced in existing customer orders are preserved untouched as Draft so order history is never altered.

### Bulk Selection & Actions (`/admin/products`)
- **Select Individual or All Products**: Check individual product rows, click **Select all** in the table toolbar to select the current page, or click **Select all matching products** to act across all filtered results spanning multiple pages.
- **Bulk Actions**: With one or more products selected, use **Set Active**, **Set Draft**, **Delete** (enforces the Draft-first rule), or **Clear**.

---

## 4. Order Fulfillment Workflow

Navigate to **Admin → Orders** (`/admin/orders`) to manage customer orders.

### Order Status Lifecycle

```
[ pending ] ──► [ confirmed ] ──► [ shipped ] ──► [ out_for_delivery ] ──► [ delivered ]
     │                 │                │
     ▼                 ▼                ▼
[ cancelled ]     [ cancelled ]    [ cancelled ]  (Automatically restores stock)
```

1. **`pending` (Order Placed)**:
   - The customer completed checkout. Inventory was atomically decremented in the database.
   - **Action**: Staff contacts the customer via phone call or WhatsApp to verify delivery address and intent to receive the parcel.
2. **`confirmed` (Customer Verified)**:
   - Staff verified the customer. Warehouse packages the parcel and schedules courier handover.
   - Customer receives a status update email if an email address is on file.
3. **`shipped` (In Transit to Courier)**:
   - Parcel handed over to the courier (e.g. Steadfast, Pathao, RedX).
   - Customer receives a status update email if an email address is on file.
4. **`out_for_delivery` (Optional Delivery Milestone)**:
   - Courier rider is delivering the parcel today.
5. **`delivered` (Fulfilled & Paid)**:
   - Courier successfully collected Cash-on-Delivery and delivered the goods. Order is complete.
   - Customer receives a status update email if an email address is on file.
6. **`cancelled` (Restocked)**:
   - Customer requested cancellation or failed phone verification.
   - **Crucial**: Setting status to `cancelled` automatically triggers database inventory restitution, adding the item quantities back into available stock.

### Delivery Zones & Fees (Cash on Delivery)
- **Inside Dhaka**: ৳70 flat delivery fee.
- **Outside Dhaka**: ৳120 flat delivery fee across all districts of Bangladesh.
- **Store Pickup**: ৳0 (free).

---

## 5. Homepage Visual Merchandising

Navigate to **Admin → Storefront** (`/admin/storefront`) to adjust homepage merchandising without touching code.

### Hero Carousel Manager
- **Headline & Subtext**: Customize the primary promotional message.
- **Badge Text & Color Preset**: Set seasonal labels (e.g. *"New Collection"*, *"Limited Stock"*) with presets (`gold`, `forest`, `crimson`, `ocean`, `slate`).
- **Destination Link**: Specify where the banner links (e.g. `/products?category=bamboo-crafts`).
- **Artwork Upload**: High-resolution wide banner image.
- **Active Toggle**: Enable or disable slides instantly.

### Category Collage Manager (7-Slot Grid)
The homepage features a curated **7-slot visual collage** of top product categories:
- Toggle categories between **Available** and **Featured in Collage** (maximum 7).
- Reorder slots using the **Up / Down** controls to assign which category occupies the primary prominent visual tile.
- Upload high-quality category cover photography (JPEG, PNG, or WebP, max 5 MB).

---

## 6. Staff & Security Administration

Navigate to **Admin → Staff** (`/admin/staff`) *(Admin role only)*.

### Adding New Staff
1. Have the employee create a customer account on the storefront via `/signup`.
2. In **Add Staff Member**, enter their **Account Email** and click **Add Staff**.
3. The user is promoted to `staff` and immediately gains access to `/admin`.
*(Note: To promote another user to `admin`, run `supabase/scripts/bootstrap-admin.sql` in the Supabase SQL Editor.)*

### Audit Trail
Every staff promotion or demotion via `/admin/staff` writes an immutable record to `admin_audit_log` (storing performer, action, target user/email, old role, new role, and timestamp), inspectable in the Supabase Dashboard.

---

## 7. Customer Suggestions

Customers can submit product sourcing requests via the **"Special Requests"** section (`#suggest`) on the storefront homepage.
- Submissions are emailed to `SUGGESTION_RECIPIENT_EMAIL` (falling back to `ADMIN_NOTIFICATION_EMAIL`).
- **Anti-Spam Bot Defense**: The form includes a hidden honeypot field. Automated bots filling the honeypot receive a silent success response without sending email.

---

## 8. Incident & Emergency Runbook

### Scenario A: Customer Requests Order Cancellation
- **Within 24 hours (Pending)**: Authenticated customers can cancel eligible orders directly from `/account/orders`, or staff can cancel from the admin panel:
  1. Open `/admin/orders/[id]`.
  2. Select **Cancelled** in the order status dropdown and confirm **Cancel Order** in the dialog.
  3. The system automatically executes `increment_stock`, returning quantities to the catalog.

### Scenario B: Physical Stock Does Not Match Database Count
If warehouse physical inventory is lower than the database count:
1. Immediately navigate to `/admin/products/[id]`.
2. Locate the specific variant row in the inventory table.
3. Overwrite the **Stock Qty** field with the true physical count.
4. Click **Save Changes** in the sticky header.
5. If physical stock is 0, the storefront displays out-of-stock state and prevents checkout.

### Scenario C: Customer Reports "Too Many Requests" (Rate Limit Error)
Bashtoli protects against bots and abuse via Upstash Redis (`rl:auth`, `rl:otp-send`, `rl:otp-verify`, `rl:order`, `rl:checkout`, `rl:search`):
1. Ask the customer to wait 60 seconds (or 15 minutes for repeated OTP attempts) and retry.
2. In an emergency, the store administrator can log into the Upstash Redis Console and delete the relevant keys (such as `rl:order:<ip>` or `rl:checkout:<ip>`).

### Scenario D: Courier Cash-on-Delivery Reconciliation
When courier disbursements are deposited to the company bank account:
1. Cross-reference the courier consignment bill against orders marked `delivered` in `/admin/orders`.
2. Verify total collected: `Item Subtotal + Delivery Fee (৳70 or ৳120)`.
3. If an order was rejected by the customer at doorstep:
   - Mark order status as **Cancelled** in the admin panel to replenish inventory once the returned parcel arrives back at the warehouse.
