# Installing Top hosts Monzphere on Zabbix 8.0

Module id: `tophostsmonzphere`. It sits alongside the stock **Top hosts** widget (`tophosts`). Nothing in the stock widget is changed or replaced.

Tested on: Zabbix **8.0.0** frontend, PHP 8.5.

## 1. Deploy the files

Run on the Zabbix frontend server, as a user with sudo:

```bash
cd /tmp
git clone -b zabbix-8.0 https://github.com/lewisburgess/TopHostMonzphere.git

# Install into the modules directory. The folder name is up to you; the manifest id is what counts.
sudo mkdir -p /usr/share/zabbix/ui/modules/TopHostMonzphere
sudo rsync -a --delete --exclude '.git' /tmp/TopHostMonzphere/ /usr/share/zabbix/ui/modules/TopHostMonzphere/

# Files only need to be readable by the web server user (www-data on Ubuntu/Debian).
sudo chown -R root:root /usr/share/zabbix/ui/modules/TopHostMonzphere
sudo find /usr/share/zabbix/ui/modules/TopHostMonzphere -type d -exec chmod 755 {} \;
sudo find /usr/share/zabbix/ui/modules/TopHostMonzphere -type f -exec chmod 644 {} \;

rm -rf /tmp/TopHostMonzphere
```

You don't need to restart PHP-FPM, nginx or zabbix-server. The frontend reads modules on every request.
If OPcache is set with `opcache.validate_timestamps=0`, PHP-FPM needs a reload to pick up later **updates**. A first install is new files, so it isn't affected.

After an update, viewers should hard-refresh (Ctrl+F5) so the browser loads the new JS and CSS.

## 2. Enable it

1. Go to **Administration → General → Modules**.
2. Click **Scan directory**. **Top hosts Monzphere** appears, disabled.
3. Click its **Disabled** status (or tick it and press **Enable**) to enable it.
4. On a dashboard, choose **Edit dashboard → Add widget**. **Top hosts Monzphere** is now in the type list.

To move an existing stock Top hosts widget over, change its *Type* in the widget edit dialog. The column configuration uses the same fields, but check the columns afterwards. In an API script, change the widget's `type` from `tophosts` to `tophostsmonzphere` in `dashboard.update`.

## 3. Using it

- **Click a value** to open the item's graph (numeric) or values table (text). Sparkline and bar/indicator cells work the same way, and Ctrl/⌘-click opens a new tab. Set *Value click* to *Item menu* to get the standard item menu instead.
- **Hover a numeric value** for a mini graph card with min / avg / max and a 1h / 24h / 7d switcher. On touch screens, tap once for the card and again for the full graph.
- **Sort** by clicking a column header; click again to reverse. The choice is remembered per widget in the browser.
- **Filter** with the search box above the table. It matches any visible column.
- **Columns** opens a checklist to show or hide columns. The choice is saved in the viewer's Zabbix user profile.
- Clicking anywhere else on a row still selects the host and broadcasts it to listening widgets, as in stock.
- Binary columns keep the stock **Show** button and thumbnails.

All options are in the widget edit form and are listed with their API field names in the [README](README.md#dashboard-api-fields).

## 4. Rollback

Dashboards that use this widget show an "inaccessible widget" placeholder while the module is disabled or removed. The widget configuration stays in the database. Re-enabling the module brings the widgets back unchanged.

1. **Administration → General → Modules**: click **Enabled** on *Top hosts Monzphere* to disable it. That is enough to roll back.
2. Optionally remove the files:
   ```bash
   sudo rm -rf /usr/share/zabbix/ui/modules/TopHostMonzphere
   ```
   Then click **Scan directory** again so the module entry is cleaned up.
3. If dashboards need to work without the module, change those widgets back to the stock **Top hosts** type, in the UI or with `dashboard.update`.

To roll back an **upgrade** of the module, re-deploy the previous commit or tag with the rsync command in step 1.
