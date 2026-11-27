# TopHostMonzphere (Zabbix 8.0)

This is a fork of the Zabbix **Top hosts** dashboard widget, packaged as a frontend module. It keeps every Zabbix 8.0 Top hosts feature and adds the following:

| Feature | What it does |
|---|---|
| **Click-through** | Clicking an item value opens that item's **graph** (numeric items) or its **values table** (text items). This works for plain values, bar/indicator gauges and sparklines, and the pages are live. Set `value_click=1` to get the standard item menu instead (Graph / Values / Latest data / config). The host name keeps the host menu. |
| **Hover graph preview** | Hovering over a numeric value shows a small floating card after 300 ms. The card shows host · item, the current value, a live line graph, and min / avg / max for the period. It has a **1h / 24h / 7d** switcher plus **Open graph** and **History** links. Only one card is open at a time. It flips near the screen edges, follows the light/dark theme, and closes on Esc, on scroll, or when the pointer leaves both the cell and the card. On touch screens, the first tap opens the card and a second tap (or **Open graph**) opens the full graph. |
| **Sortable headers** | Click a header to sort ascending, and click again for descending. This works on any column, and numbers sort by their raw value, so `1.2 Gbps` comes above `900 Mbps`. Empty cells always go last. The configured *Order by* is the default. The chosen sort is kept through auto-refresh and remembered per widget in the browser (localStorage). |
| **Filter box** | A search box above the table. Typing filters rows live, case-insensitive, across every visible column (host, IP, make, model, firmware…). It shows *shown / total*, and Esc clears it. The filter and the caret position survive auto-refresh. |
| **URL links** | A text column whose resolved value is an `http(s)://` URL becomes a link that opens in a new tab. For example, the text `http://{HOST.IP}` shows as `10.1.2.3` and opens the camera's web page. Text columns still resolve `{HOST.*}`, `{INVENTORY.*}` and user macros exactly as in stock. |
| **Show / hide columns** | A **Columns** button at the right of the filter bar opens a checklist of the column headers. Untick a column to hide it (a double column such as sparkline + value hides both cells), and **Show all** brings everything back. The host name column is always shown, and the last visible column can't be hidden. The button shows how many columns are hidden. The filter box only searches visible columns. Each viewer's choice is saved per widget in **their Zabbix user profile**, so it follows their login to any PC or browser and survives auto-refresh and reloads (unsaved widgets, e.g. while a new dashboard is being built, fall back to the browser's localStorage). An admin can hide columns by default with `hidden_columns`; viewers can still turn them back on, and **Reset to default** returns to the admin's list. |
| **Large tables** | The header row and filter bar stay fixed while the table scrolls inside the widget. Up to 1000 rows (`show_lines`) are supported. Sorting and filtering are done in the browser, so 200 rows stay responsive. |

Stock Zabbix 8.0 features kept: sparkline (`display=6`), bar/indicators, thresholds, highlights, aggregate functions with `time_period`, `history` data source, binary values and thumbnails, the maintenance icon, and host/group broadcast to and from other widgets.

The widget type id is **`tophostsmonzphere`** (namespace `Modules\TopHostsMonzphere`), so it runs alongside the stock `tophosts` widget.

Originally by [Monzphere](https://github.com/Monzphere/TopHostMonzphere). It was ported to Zabbix 7.4 and then 8.0 by Lewis Burgess.

- Install, enable and rollback steps: **[INSTALL.md](INSTALL.md)**
- Branches: `zabbix-8.0` is the Zabbix 8.0 version (this one). `main` is the Zabbix 7.4 version.

## Dashboard API fields

Use these in the `dashboard.create` / `dashboard.update` API methods. Every stock `tophosts` field works unchanged. To switch an existing widget over, change its `"type": "tophosts"` to `"type": "tophostsmonzphere"` and optionally add the new fields below.

Field types: `0` = integer, `1` = string.

### New widget-level fields

| Feature | Field | Type | Values (default **bold**) |
|---|---|---|---|
| Filter box | `show_filter` | 0 | `0` off, **`1`** on |
| Click-through | `value_click` | 0 | **`0`** open graph (numeric) / values table (text), `1` item context menu |
| Hover preview | `hover_graph` | 0 | `0` off, **`1`** on (numeric items only) |
| Hover preview period | `hover_period` | 0 | `3600`, **`86400`**, `604800` (seconds; the card's switcher can change it per popup) |
| Link column | `url_links` | 0 | `0` off, **`1`**: text columns whose value is an http(s) URL become new-tab links |
| Columns menu | `column_toggle` | 0 | `0` off, **`1`**: show the **Columns** show/hide button in the filter bar (the bar appears even if `show_filter=0`) |
| Hidden by default | `hidden_columns` | 1 | Comma-separated column names (the column `name`), matched case-insensitively with spaces trimmed, e.g. `MAC, Firmware, Serial`. Default **empty**. Host name columns can't be hidden. Columns with the same name hide together. |
| Column visibility | *(no field)* | | Per Zabbix user: table `profiles`, `idx2` = widget ID, `web.dashboard.widget.thm.columns.state` (signature of `hidden_columns`) and `web.dashboard.widget.thm.columns.<n>` (one hidden column name each), written by action `widget.tophostsmonzphere.columns.update` (POST JSON, CSRF-protected). A choice saved in the browser by version 8.0.0-3 is moved to the profile on first load. If an admin changes `hidden_columns`, saved choices made against the old list are ignored and the new defaults apply. Unsaved widgets use localStorage `tophostsmonzphere.columns.<id>`. |
| Sort | *(no field)* | | Client-side. The default comes from the stock `column` (Order-by column index) and `order` (`2` top N, `3` bottom N) fields. The user's choice is kept in localStorage under `tophostsmonzphere.sort.<widgetid>`. |

### Stock column fields (unchanged, for reference)

| Feature | Field(s) |
|---|---|
| Column type | `columns.N.name` (str), `columns.N.data` (int: `1` item value, `2` host name, `3` text) |
| Text / link column | `columns.N.text` (str, macros resolved, e.g. `http://{HOST.IP}`, `{INVENTORY.LOCATION}`) |
| Item | `columns.N.item` (str, item name pattern) |
| Display | `columns.N.display_value_as` (int: `0` numeric, `1` text, `2` binary), `columns.N.display` (int: `1` as is, `2` bar, `3` indicators, `6` sparkline), `columns.N.decimal_places` (int), `columns.N.min` / `columns.N.max` (str, for bars) |
| Sparkline | `columns.N.sparkline.width` (int 0-10), `columns.N.sparkline.fill` (int 0-10), `columns.N.sparkline.color` (str hex), `columns.N.sparkline.time_period.from` / `.to` (str, e.g. `now-24h` / `now`), `columns.N.sparkline.history` (int: `0` auto, `1` history, `2` trends) |
| Thresholds | `columns.N.thresholds.M.color` (str hex) and `columns.N.thresholds.M.threshold` (str). The API returns these as `columnsthresholds.N.color.M` / `columnsthresholds.N.threshold.M`, and both forms are accepted. |
| Highlights (text) | `columns.N.highlights.M.color`, `columns.N.highlights.M.pattern` |
| Aggregation | `columns.N.aggregate_function` (int: `0` none, `1` min, `2` max, `3` avg, `4` count, `5` sum, `6` first, `7` last), `columns.N.time_period.from` / `.to` |
| Data source | `columns.N.history` (int: `0` auto, `1` history, `2` trends) |
| Base colour | `columns.N.base_color` (str hex) |
| Rows | `column` (int, Order-by column index), `order` (int), `show_lines` (int 1-1000), `maintenance` (int), `groupids.N`, `hostids.N`, `evaltype`, `tags.N.*` |

Backward compatibility: a configuration saved with `columns.N.items.0` (7.0-era) is read as `columns.N.item`. The Zabbix 7.4 field names are the same as 8.0, so old 7.4 configurations load as-is.

### Example: CCTV camera table

An example column list for one site's cameras, built for the `dashboard.update` API.

```python
def I(name, value): return {"type": 0, "name": name, "value": value}   # integer field
def S(name, value): return {"type": 1, "name": name, "value": value}   # string field

cols = [
    ("Camera",            {"data": 2}),
    ("IP",                {"data": 3, "text": "http://{HOST.IP}"}),        # rendered as link "10.x.x.x" -> camera web page
    ("Ping",              {"data": 1, "item": "ICMP ping"}),               # + thresholds 0 red / 1 green
    ("Avail 24h",         {"data": 1, "item": "Availability 24h", "decimal_places": 1}),
    ("Avail 7d",          {"data": 1, "item": "Availability 7d",  "decimal_places": 1}),
    ("Uptime",            {"data": 1, "item": "Uptime"}),
    ("Traffic out (24h)", {"data": 1, "item": "eth0: out", "display": 6, "decimal_places": 1,
                           "sparkline.width": 1, "sparkline.fill": 3, "sparkline.color": "42A5F5",
                           "sparkline.time_period.from": "now-24h", "sparkline.time_period.to": "now",
                           "sparkline.history": 0}),
    ("Link",              {"data": 1, "item": "eth0: speed"}),
    ("Make",              {"data": 1, "item": "Make",     "display_value_as": 1}),
    ("Model",             {"data": 1, "item": "Model",    "display_value_as": 1}),
    ("Firmware",          {"data": 1, "item": "Firmware", "display_value_as": 1}),
    ("Clock drift",       {"data": 1, "item": "Clock drift"}),
    ("CPU",               {"data": 1, "item": "CPU used %"}),
]
fields = []
for n, (name, c) in enumerate(cols):
    fields.append(S(f"columns.{n}.name", name))
    for k, v in c.items():
        fields.append(I(f"columns.{n}.{k}", v) if isinstance(v, int) else S(f"columns.{n}.{k}", v))
# thresholds, e.g. availability on column 3:
fields += [S("columns.3.thresholds.0.color", "E65660"), S("columns.3.thresholds.0.threshold", "0"),
           S("columns.3.thresholds.1.color", "FFBF00"), S("columns.3.thresholds.1.threshold", "95"),
           S("columns.3.thresholds.2.color", "4CAF50"), S("columns.3.thresholds.2.threshold", "99.5")]
fields += [I("column", 3), I("order", 3), I("show_lines", 1000), I("maintenance", 1),
           I("show_filter", 1), I("value_click", 0), I("hover_graph", 1), I("hover_period", 86400), I("url_links", 1),
           I("column_toggle", 1), S("hidden_columns", "MAC, Serial")]
widget = {"type": "tophostsmonzphere", "name": "Site cameras", "x": 0, "y": 0, "width": 72, "height": 40, "fields": fields}
```

## Zabbix 8.0 compatibility report

Checked against the stock Zabbix 8.0.0 frontend (`ui/widgets/tophosts`).

| Area | 7.4 fork | Zabbix 8.0.0 stock | What the port does |
|---|---|---|---|
| Manifest | v2.0. Two actions (view, column.edit). | v2.0 (`MAX_MANIFEST_VERSION = 2`). Five actions: view, column.edit, `binary_value.get`, `image_value.get`, `value.check`. | Keeps manifest v2. Adds the three binary/thumbnail actions plus `item.preview` (hover card data), all under `widget.tophostsmonzphere.*`. Adds `columns.update` (saves each viewer's hidden columns). |
| Namespaces / classes | `Modules\TopHostsMonzphere`, `WidgetViewMonzphere`, `ColumnEditMonzphere` | `Widgets\TopHosts`, `WidgetView`, `ColumnEdit` | Keeps the module namespace and class names. Adds `BinaryValueGet`, `ImageValueGet`, `ValueCheck` and `ItemPreview`. |
| `CWidgetFieldColumnsList` | 7.x copy, installed by `setup.sh` from the stock widget | Adds `DISPLAY_SPARKLINE = 6`, `SPARKLINE_DEFAULT`, `display_value_as`, highlights, `show_thumbnail`, per-column `history` and aggregate `time_period` | Replaced with the 8.0 versions of `CWidgetFieldColumnsList`, `CWidgetFieldColumnsListView` and `WidgetForm`. These are bundled in the repo, so `setup.sh` has been removed. |
| `WidgetForm` | 7.x fields | Sparkline defaults when columns are re-ordered; groupids/hostids passed to the column editor | 8.0 version, plus the five widget-level fields above and the `columns.N.items.0` → `columns.N.item` compatibility mapping. |
| `actions/WidgetView*.php` | 7.x data fetch | Master/sparkline item values, `addDataSource`, binary values, text-column macros | 8.0 logic unchanged (macros resolve exactly as stock), plus it passes the new options to the view. |
| Column editor | 7.4 | 8.0: sparkline, highlights, display-as and thumbnail options | 8.0 versions. Form name and overlay id are renamed to `tophostsmonzphere_column` and `tophostsmonzphere-column-edit-overlay` so they can't clash with stock. |
| `views/widget.view.php` | 7.x rendering plus sort headers | 8.0 rendering | 8.0 rendering plus sort attributes, filter bar, click-through links, `data-preview-itemid` and URL links. Global helpers are prefixed `thm*`. |
| JS class | `CWidgetTopHostsMonzphere` (7.x, parsed markup to sort) | `CWidgetTopHosts`: thumbnails, binary hintboxes, referred-host auto-select | 8.0 class renamed, plus sorting on `data-sort-value` with localStorage, the filter, and the hover card (fetches `item.preview`, draws its own SVG). Translation strings now use the module's actual JS asset name. |
| CSS | Forced `table-layout: fixed` on every `.list-table` (global) | Theme CSS is scoped to `div.dashboard-widget-tophosts` | The global override is gone (it broke 8.0 sparkline columns and leaked into other widgets). The stock rules are copied for `.dashboard-widget-tophostsmonzphere`, plus styles for sticky header, filter bar, sort arrows and the hover card. The card uses Zabbix's own `.overlay-dialogue` for themed colours. |
| Upgrading from 7.x | | | Field names are unchanged from 7.4, so existing `tophostsmonzphere` widgets load as-is once the 8.0 module is installed. 7.0-era `columns.N.items.0` is mapped to `columns.N.item`. |

### How click-through and hover work

- **Direct mode (`value_click=0`).** The value is an `<a>` to `history.php?action=showgraph&itemids[]=…` for numeric items, or `…action=showvalues…` for text items. These are the same pages the stock item menu opens, and they are live. Sparkline and bar cells navigate on click (Ctrl/⌘-click opens a new tab).
- **Menu mode (`value_click=1`).** The value calls `CMenuPopupHelper::getItem()`, the same call the stock *Top items* widget makes. The menu respects role permissions.
- **Hover card.** `zabbix.php?action=widget.tophostsmonzphere.item.preview&itemid=…&period=…&width=340` returns JSON with the item and host name, the last value, min/avg/max and a bucketed series. It reads through `API::Item()->get()` (so the user's permissions apply) and the same history manager calls the stock sparkline uses (`getGraphAggregationByWidth`, history or trends picked automatically). Nothing is cached server-side. In the browser, results are cached per item/period until the next widget refresh.
- The full raw value is shown as the link's tooltip (`title`) instead of a click hintbox.

### Testing

- Runs in production on Zabbix 8.0.0 (PHP 8.5), with tables of up to ~200 hosts.
- `php -l` passes for every PHP file, `node --check` passes for the widget JS, and the manifest parses as JSON.
- The bundled stock files differ from 8.0 only in the namespace, action id and form/overlay id renames, plus the documented additions.
