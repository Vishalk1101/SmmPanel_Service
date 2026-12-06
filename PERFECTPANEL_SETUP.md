# PerfectPanel Setup Guide

*Tesky SMM Services*

Menu names in PerfectPanel may differ slightly from the ones below. The steps are the same.

## Before you open PerfectPanel

Check each of these first:

- **Backend running.** The `uvicorn` terminal shows `Uvicorn running on http://127.0.0.1:8000`.
- **Tunnel running against port 8000.** `cloudflared tunnel --url http://localhost:8000` is open, and you have the current `https://….trycloudflare.com` address.
- **Service switched on.** In the dashboard, open Instagram, Followers, Configuration. Min and max are saved, "Offer this service to PerfectPanel" is ticked, and the status line is green.
- **Tunnel and key work.** This command returns the balance:

```
curl.exe -X POST https://YOUR-ADDRESS/api/v2 -d "key=YOUR_KEY" -d "action=balance"
```

## Part 1: Add your service as a provider

1. Sign in to your PerfectPanel **admin** area.
2. Go to **Providers** and click **Add New Provider**.
3. Fill in:
   - **Name:** any, for example `Tesky`
   - **API URL:** `https://YOUR-ADDRESS.trycloudflare.com/api/v2`
   - **API key:** your `PANEL_API_KEY`
   - **Currency:** `USD`
4. Save. The balance (999999) should appear next to the provider. That means the connection works.

## Part 2: Import the service

1. Go to **Services** and choose **Import from Provider**.
2. Select your provider and import **Instagram Followers**.
3. Check the imported values: minimum 5, maximum 100,000 (or whatever you saved).
4. Set a **selling price** and a category. If the panel complains that the rate is 0, put a small placeholder like `0.01` in Configuration in your dashboard and import again.
5. **Keep the service hidden or disabled for customers.** Deliveries are still simulated, so a real customer would see a fake Completed order.

## Part 3: Place a test order

1. Order the service from a test account or admin order form.
2. Use a quantity between your min and max, and a link like `https://instagram.com/test_user`.
3. In your dashboard, open Instagram, Followers, Track orders.
4. Watch it go **Pending, then In progress**, with a start count. The "Panel last checked" column fills in once the panel asks about it.

## Part 4: Test the other cases

- **Same link again while the first order is active.** Expected: the panel shows the order as **Fail** with "You already have an active order number … Please try later." Nothing new appears in your tracker.
- **A link that isn't a valid profile** (for example `https://instagram.comxyz/abc`). Expected: the order appears, then is **Canceled** with "Invalid Instagram profile link".
- **Cancel an order from the panel.** Expected: your tracker shows Partial or Canceled.
- **Terminate an order from your dashboard.** Expected: the panel's next status check shows it.
- **Let one order run to the end.** Expected: the panel shows **Completed**.

For each case, also check what happens to the customer's money in the panel (refund or charge). Fail, Canceled and Partial are where this matters.

## Things to write down

- How the panel shows a Fail from your error message, and whether it refunds automatically.
- How often "Panel last checked" updates. This is the panel's polling interval.
- Anything the panel rejects on import or on placing an order.

## If something goes wrong

- **Panel can't save the provider.** The tunnel address changed or its terminal closed, the key is wrong, or the URL is missing `/api/v2`.
- **Balance appears but there is nothing to import.** The service switch is off or min and max aren't saved. Check with `-d "action=services"`.
- **Order never appears in your tracker.** The tunnel or backend stopped, or the panel still points at an old tunnel address.
- **Order shows Fail in the panel.** Read the message. It is usually a quantity outside min and max, a duplicate link, or "Incorrect service ID".

## Keep in mind

- **Three things must stay running:** the backend, the tunnel and your computer awake.
- **A restarted tunnel gives a new address.** Update the API URL in the provider settings.
- **If you change min or max later,** update or re-import the service in the panel too, since it keeps its own copy.
- **Before real customers,** you need the real delivery work, proper login with 2FA, and a permanent address instead of the free tunnel.
