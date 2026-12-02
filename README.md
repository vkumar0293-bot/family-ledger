# Family Ledger

A personal app to track:

- **Buildings**: name, type, address, number of units, property tax, electricity and water numbers. Each building shows occupied and vacant units, monthly rent, rent collected, pending rent and deposits held. Tenants and bills can be linked to a building, and the dashboard shows rent and bills per building.
- **Tenants and rent**: monthly rent, due day, deposit, yearly increase, agreement dates, the agreement file (PDF/photo), payment history, a 6-month rent register, and WhatsApp rent reminders.
- **Rental agreements**: click **📝 Make agreement** on a tenant to generate a standard Indian residential rental agreement or commercial lease. It's filled in from the tenant and building: owner, tenant, premises, rent (in figures and words), deposit, increase, term, lock-in, notice, maintenance, painting, stamp duty, witnesses, fixtures annexure and extra clauses. You can edit the wording in the preview, then **Print / Save PDF** or download a **Word** file. Your field values are saved for next time and for renewals. It's a template, not legal advice: get long or high-value leases checked, and register them where the law requires.
- **Shop collection**: one entry per day split into **Paytm / PhonePe / Cash**, with month totals, a daily chart and CSV export.
- **Bills and reminders**: repeating bills (monthly, every 2/3/6 months, yearly). Marking a bill paid moves it to its next due date.
- **Loans**: loans you took (EMIs) and loans you gave (money owed to you). EMIs are worked out for you, and outstanding balance and months left are estimated.
- **Dashboard**: monthly money in vs out, net, rent collected, shop split by mode, a "Needs attention" list (overdue or upcoming bills, rent, EMIs, expiring agreements), and a 6-month trend.

## How to open

Double-click `index.html`. It opens in Chrome or Edge and works offline. Nothing needs installing.

## On your phone

The app is online at **https://vkumar0293-bot.github.io/family-ledger/**.

- **Android (Chrome):** open the link, tap **⋮ → Add to Home screen → Install**.
- **iPhone (Safari):** open the link, tap **Share → Add to Home Screen**.

Once installed it opens like a normal app, works offline and keeps its own data on the phone. To copy your records from the computer, use **Export backup** on the computer, send the file to your phone (WhatsApp to yourself, Google Drive, etc.), then use **Import backup** on the phone. Importing replaces whatever is already on that device.

Only the app's code is on GitHub. Your records never leave your devices.

## Updating the app

After changing any file, increase `VERSION` in `sw.js` (for example `v1` → `v2`), then push to GitHub. Phones pick up the new version the second time the app is opened after the update.

## Your data

- Everything is stored **only in this browser on this computer**. Nothing is uploaded anywhere.
- Go to **Settings → Export backup** regularly. The backup is one `.json` file and includes the agreement files. Keep it in this OneDrive folder.
- Use **Import backup** to restore your data or move it to another computer or browser.
- If you clear your browser data, records saved since your last backup are lost.

## Reminders on your phone

The app can't alert you while it's closed. Use **Bills → 📅 Add to calendar** to download a `.ics` file. Open it, or import it into Google Calendar or Outlook, and you get repeating events with alerts for every bill, rent due date, EMI and agreement expiry. Download it again whenever you add new items.
