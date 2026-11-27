/*
** Copyright (C) 2001-2026 Zabbix SIA
**
** This program is free software: you can redistribute it and/or modify it under the terms of
** the GNU Affero General Public License as published by the Free Software Foundation, version 3.
**
** This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
** without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
** See the GNU Affero General Public License for more details.
**
** You should have received a copy of the GNU Affero General Public License along with this program.
** If not, see <https://www.gnu.org/licenses/>.
**/


class CWidgetTopHostsMonzphere extends CWidget {

	static VALUE_TYPE_IMAGE = 'image';
	static VALUE_TYPE_RAW = 'raw';

	#binary_data_cache = new Map();
	#binary_buttons = new Map();

	#abort_controller = null;

	#thumbnail_loader = null;

	/**
	 * Table body of top hosts.
	 *
	 * @type {HTMLElement|null}
	 */
	#table_body = null;

	/**
	 * ID of selected host.
	 *
	 * @type {string|null}
	 */
	#selected_hostid = null;

	/**
	 * Client-side sort state (Monzphere addition). Column index refers to the widget's column configuration.
	 *
	 * @type {{column: string|null, order: string}}
	 */
	#current_sort = {
		column: null,
		order: 'asc'
	};

	#sort_loaded = false;

	// Filter box state, kept across refreshes.
	#filter_text = '';
	#filter_focus = null;

	// Column show/hide state: lower-cased column names hidden by the viewer (or by the widget's defaults).
	#hidden_columns = new Set();
	#columns_signature = null;
	#columns_menu = null;
	#columns_button = null;

	// Hover preview state.
	#last_pointer_type = 'mouse';
	#preview = null;
	#preview_target = null;
	#preview_period = null;
	#preview_cache = new Map();
	#preview_show_timer = null;
	#preview_hide_timer = null;
	#preview_abort = null;
	#doc_listeners = null;

	setContents(response) {
		super.setContents(response);

		if (this.#abort_controller !== null) {
			this.#abort_controller.abort();
			this.#abort_controller = null;
		}

		this.#table_body = this._body.querySelector(`.${ZBX_STYLE_LIST_TABLE}`);

		if (this.#table_body === null) {
			return;
		}

		this.#table_body.addEventListener('click', e => this.#onTableBodyClick(e));

		// Monzphere additions: click-through on whole cells, hover preview, touch handling.
		this.#table_body.addEventListener('click', e => this.#onTableClickCapture(e), true);
		this.#table_body.addEventListener('pointerdown', e => this.#last_pointer_type = e.pointerType);
		this.#table_body.addEventListener('pointerover', e => this.#onPointerOver(e));
		this.#table_body.addEventListener('pointerout', e => this.#onPointerOut(e));

		this.#hidePreview();
		this.#preview_cache.clear();
		this.#initDocumentListeners();

		// Opaque background for the sticky header / filter bar, taken from the theme's table background.
		this._contents.style.setProperty('--thm-bg', getComputedStyle(this.#table_body).backgroundColor);

		// Keep the user's chosen sort across the widget's periodic refresh (and page reloads via localStorage).
		this.#loadSort();
		this.#applySort();
		this.#loadColumns();
		this.#applyColumns();
		this.#initFilter();
		this.#initColumnsButton();

		this.#loadThumbnails(this.#makeUrls());

		if (this.isReferred() && (this.isFieldsReferredDataUpdated() || !this.hasEverUpdated())) {
			if (this.#selected_hostid === null || !this.#hasSelectable()) {
				this.#selected_hostid = this.#getDefaultSelectable();
			}

			if (this.#selected_hostid !== null) {
				this.#selectHost();
				this.#broadcastSelected();
			}
		}
		else if (this.#selected_hostid !== null) {
			this.#selectHost();
		}
	}

	onReferredUpdate() {
		if (this.#table_body === null || this.#selected_hostid !== null) {
			return;
		}

		this.#selected_hostid = this.#getDefaultSelectable();

		if (this.#selected_hostid !== null) {
			this.#selectHost();
			this.#broadcastSelected();
		}
	}


	promiseReady() {
		return Promise.all([super.promiseReady(), this.#thumbnail_loader].filter(promise => promise));
	}

	#getDefaultSelectable() {
		const row = this.#table_body.querySelector('[data-hostid]');

		return row !== null ? row.dataset.hostid : null;
	}

	#hasSelectable() {
		return this.#table_body.querySelector(`[data-hostid="${this.#selected_hostid}"]`) !== null;
	}

	#selectHost() {
		const rows = this.#table_body.querySelectorAll('[data-hostid]');

		for (const row of rows) {
			row.classList.toggle(ZBX_STYLE_ROW_SELECTED, row.dataset.hostid === this.#selected_hostid);
		}
	}

	#broadcastSelected() {
		this.broadcast({
			[CWidgetsData.DATA_TYPE_HOST_ID]: [this.#selected_hostid],
			[CWidgetsData.DATA_TYPE_HOST_IDS]: [this.#selected_hostid]
		});
	}

	#onTableBodyClick(e) {
		const header = e.target.closest('th.sortable-monzphere');

		if (header !== null) {
			this.#onHeaderClick(header);

			return;
		}

		// Links, hintboxes and click-through cells (sparkline / bar gauge) must not change the selected host.
		if (e.target.closest('a') !== null || e.target.closest('[data-hintbox="1"]') !== null
				|| e.target.closest('[data-menu-popup]') !== null || e.target.closest('td[data-href]') !== null) {
			return;
		}

		const row = e.target.closest('[data-hostid]');

		if (row !== null) {
			this.#selected_hostid = row.dataset.hostid

			this.#selectHost();
			this.#broadcastSelected();
		}
	}

	#onHeaderClick(header) {
		const column = header.dataset.column;

		if (this.#current_sort.column === column) {
			this.#current_sort.order = this.#current_sort.order === 'asc' ? 'desc' : 'asc';
		}
		else {
			this.#current_sort.column = column;
			this.#current_sort.order = 'asc';
		}

		this.#applySort();
		this.#saveSort();
	}

	#sortStorageKey() {
		return `tophostsmonzphere.sort.${this._widgetid ?? this.getUniqueId()}`;
	}

	#loadSort() {
		if (this.#sort_loaded) {
			return;
		}

		this.#sort_loaded = true;

		try {
			const saved = JSON.parse(localStorage.getItem(this.#sortStorageKey()) ?? 'null');

			if (saved !== null && typeof saved.column === 'string' && ['asc', 'desc'].includes(saved.order)) {
				this.#current_sort = {column: saved.column, order: saved.order};
			}
		}
		catch (e) {
			// Storage unavailable or corrupt: fall back to the configured "Order by".
		}
	}

	#saveSort() {
		try {
			localStorage.setItem(this.#sortStorageKey(), JSON.stringify(this.#current_sort));
		}
		catch (e) {
			// Ignore: sorting still works for this page view.
		}
	}

	#initFilter() {
		const input = this._contents.querySelector('.js-thm-filter');

		if (input === null) {
			return;
		}

		input.value = this.#filter_text;
		input.addEventListener('input', () => {
			this.#filter_text = input.value;
			this.#applyFilter();
		});
		input.addEventListener('keydown', e => {
			if (e.key === 'Escape' && input.value !== '') {
				e.stopPropagation();
				input.value = '';
				this.#filter_text = '';
				this.#applyFilter();
			}
		});

		// Restore focus/caret if the user was typing when the widget refreshed.
		if (this.#filter_focus !== null) {
			input.focus();
			input.setSelectionRange(this.#filter_focus, this.#filter_focus);
		}

		input.addEventListener('focus', () => this.#filter_focus = input.selectionStart ?? input.value.length);
		input.addEventListener('blur', () => this.#filter_focus = null);
		input.addEventListener('keyup', () => this.#filter_focus = input.selectionStart);

		this.#applyFilter();
	}

	#applyFilter() {
		const query = this.#filter_text.trim().toLowerCase();
		const rows = this.#table_body.querySelectorAll('tbody tr[data-hostid]');
		let shown = 0;

		for (const row of rows) {
			// Only visible columns take part in the filter.
			const text = query === ''
				? ''
				: [...row.cells].filter(cell => !cell.classList.contains('thm-col-hidden'))
					.map(cell => cell.textContent).join(' ').toLowerCase();
			const match = query === '' || text.includes(query);

			row.hidden = !match;
			shown += match ? 1 : 0;
		}

		const count = this._contents.querySelector('.js-thm-count');

		if (count !== null) {
			count.textContent = query === '' ? `${rows.length}` : `${shown} / ${rows.length}`;
		}
	}

	#applySort() {
		const {column, order} = this.#current_sort;

		for (const header of this.#table_body.querySelectorAll('th.sortable-monzphere')) {
			header.classList.remove('sort-asc', 'sort-desc');

			if (column !== null && header.dataset.column === column) {
				header.classList.add(`sort-${order}`);
			}
		}

		const tbody = this.#table_body.querySelector('tbody');

		if (column === null || tbody === null) {
			return;
		}

		const getValue = row => {
			const cell = row.querySelector(`td[data-sort-column="${column}"]`);

			return cell !== null ? cell.dataset.sortValue ?? '' : '';
		};

		const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});
		const direction = order === 'asc' ? 1 : -1;
		const rows = [...tbody.querySelectorAll('tr[data-hostid]')];

		rows.sort((row_a, row_b) => {
			const a = getValue(row_a);
			const b = getValue(row_b);

			// Empty values always go last, whichever direction.
			if (a === '' || b === '') {
				return (a === '') - (b === '');
			}

			const num_a = Number(a);
			const num_b = Number(b);

			if (!isNaN(num_a) && !isNaN(num_b)) {
				return (num_a - num_b) * direction;
			}

			return collator.compare(a, b) * direction;
		});

		tbody.append(...rows);
	}

	static #normalizeColumnName(name) {
		return String(name ?? '').trim().toLowerCase();
	}

	#columnsStorageKey() {
		return `tophostsmonzphere.columns.${this._widgetid ?? this.getUniqueId()}`;
	}

	#getDefaultHiddenColumns() {
		try {
			const names = JSON.parse(this.#table_body?.dataset.hiddenDefault ?? '[]');

			return Array.isArray(names)
				? [...new Set(names.map(CWidgetTopHostsMonzphere.#normalizeColumnName).filter(name => name !== ''))]
				: [];
		}
		catch (e) {
			return [];
		}
	}

	/**
	 * Short, stable signature of the widget's default hidden columns (stored with the viewer's choice, so a change
	 * of the defaults by the dashboard owner resets everyone to the new defaults).
	 */
	static #signature(defaults) {
		const s = JSON.stringify(defaults);
		let h = 5381;

		for (let i = 0; i < s.length; i++) {
			h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
		}

		return `v1:${h.toString(16)}`;
	}

	/** True when the choice is kept in the Zabbix user profile (saved widget); false = this browser only. */
	#usesProfile() {
		return this.#table_body?.dataset.columnsProfile === '1' && this._widgetid !== null && this._widgetid !== undefined;
	}

	#readLocalColumns(signature) {
		try {
			const saved = JSON.parse(localStorage.getItem(this.#columnsStorageKey()) ?? 'null');

			// Older (browser-only) saves used the raw JSON of the defaults as their signature.
			if (saved !== null && Array.isArray(saved.hidden)
					&& (saved.defaults === signature || CWidgetTopHostsMonzphere.#signature(JSON.parse(saved.defaults ?? 'null') ?? []) === signature)) {
				return saved.hidden.map(CWidgetTopHostsMonzphere.#normalizeColumnName);
			}
		}
		catch (e) {
			// Storage unavailable or corrupt.
		}

		return null;
	}

	/**
	 * Load the hidden columns: the viewer's saved choice, unless the widget's defaults changed since it was saved.
	 * Saved widgets keep the choice in the viewer's Zabbix user profile (follows the login to any PC/browser).
	 */
	#loadColumns() {
		const defaults = this.#getDefaultHiddenColumns();
		const signature = CWidgetTopHostsMonzphere.#signature(defaults);

		if (signature === this.#columns_signature) {
			return;
		}

		this.#columns_signature = signature;
		this.#hidden_columns = new Set(defaults);

		if (!this.#usesProfile()) {
			const local = this.#readLocalColumns(signature);

			if (local !== null) {
				this.#hidden_columns = new Set(local);
			}

			return;
		}

		let saved = null;

		try {
			saved = JSON.parse(this.#table_body.dataset.columnsSaved ?? 'null');
		}
		catch (e) {
			saved = null;
		}

		if (saved !== null && Array.isArray(saved.hidden)) {
			if (saved.state === signature) {
				this.#hidden_columns = new Set(saved.hidden.map(CWidgetTopHostsMonzphere.#normalizeColumnName));
			}

			return;
		}

		// Nothing in the profile yet: move a choice saved in this browser (before per-user storage) to the profile, once.
		const local = this.#readLocalColumns(signature);

		if (local !== null) {
			this.#hidden_columns = new Set(local);
			this.#saveColumns();
		}
	}

	#saveColumns() {
		if (!this.#usesProfile()) {
			try {
				localStorage.setItem(this.#columnsStorageKey(), JSON.stringify({
					defaults: this.#columns_signature,
					hidden: [...this.#hidden_columns]
				}));
			}
			catch (e) {
				// Ignore: the choice still applies for this page view.
			}

			return;
		}

		const hidden = [...this.#hidden_columns];

		// Keep the page's copy current, so a widget refresh before the next full load shows the same choice.
		this.#table_body.dataset.columnsSaved = JSON.stringify({state: this.#columns_signature, hidden});

		const curl = new Curl('zabbix.php');

		curl.setArgument('action', 'widget.tophostsmonzphere.columns.update');

		fetch(curl.getUrl(), {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({
				widgetid: this._widgetid,
				state: this.#columns_signature,
				hidden,
				[CSRF_TOKEN_NAME]: this.#table_body.dataset.columnsCsrf ?? ''
			})
		})
			.then(response => response.json())
			.then(response => {
				if ('error' in response) {
					throw new Error((response.error.messages ?? []).join(' '));
				}

				try {
					localStorage.removeItem(this.#columnsStorageKey());
				}
				catch (e) {
					// Ignore.
				}
			})
			.catch(e => console.warn('Top hosts Monzphere: could not save column choice to the user profile.', e));
	}

	/**
	 * Column headers in display order: {index, name, label, fixed, hidden}.
	 */
	#getColumns() {
		if (this.#table_body === null) {
			return [];
		}

		return [...this.#table_body.querySelectorAll('thead th[data-thm-col]')].map(header => {
			const fixed = header.dataset.thmFixed === '1';
			const name = CWidgetTopHostsMonzphere.#normalizeColumnName(header.dataset.name);

			return {
				index: header.dataset.thmCol,
				name,
				label: (header.dataset.name ?? '').trim() || `#${Number(header.dataset.thmCol) + 1}`,
				fixed,
				hidden: !fixed && name !== '' && this.#hidden_columns.has(name)
			};
		});
	}

	#applyColumns() {
		const columns = this.#getColumns();
		const hidden = new Set(columns.filter(column => column.hidden).map(column => column.index));

		// Never hide every column: if the saved choice would, show them all.
		if (columns.length > 0 && hidden.size === columns.length) {
			hidden.clear();
		}

		for (const cell of this.#table_body.querySelectorAll('[data-thm-col]')) {
			cell.classList.toggle('thm-col-hidden', hidden.has(cell.dataset.thmCol));
		}

		if (this.#columns_button !== null && this.#columns_button.isConnected) {
			this.#updateColumnsButton(hidden.size);
		}
	}

	#updateColumnsButton(hidden_count) {
		this.#columns_button.textContent = hidden_count > 0
			? `${t('Columns')} (${t('%1$s hidden').replace('%1$s', hidden_count)})`
			: t('Columns');
		this.#columns_button.classList.toggle('thm-columns-active', hidden_count > 0);
		this.#columns_button.setAttribute('aria-expanded', this.#columns_menu !== null ? 'true' : 'false');
	}

	#initColumnsButton() {
		this.#columns_button = this._contents.querySelector('.js-thm-columns');

		if (this.#columns_button === null) {
			this.#hideColumnsMenu();

			return;
		}

		this.#columns_button.addEventListener('click', e => {
			e.stopPropagation();

			if (this.#columns_menu !== null) {
				this.#hideColumnsMenu();
			}
			else {
				this.#showColumnsMenu();
			}
		});

		this.#updateColumnsButton(this.#table_body.querySelectorAll('thead th.thm-col-hidden').length);

		// The widget refreshed while the menu was open: rebuild it against the new button and headers.
		if (this.#columns_menu !== null) {
			this.#renderColumnsMenu();
			this.#positionColumnsMenu();
		}
	}

	#showColumnsMenu() {
		this.#hidePreview();
		this.#initDocumentListeners();

		this.#columns_menu = document.createElement('div');
		this.#columns_menu.className = 'overlay-dialogue thm-columns-menu';
		this.#columns_menu.setAttribute('role', 'dialog');
		this.#columns_menu.setAttribute('aria-label', t('Columns'));
		this.#columns_menu.addEventListener('change', e => this.#onColumnsMenuChange(e));
		this.#columns_menu.addEventListener('click', e => this.#onColumnsMenuClick(e));
		document.body.appendChild(this.#columns_menu);

		this.#renderColumnsMenu();
		this.#positionColumnsMenu();
		this.#columns_button.setAttribute('aria-expanded', 'true');
	}

	#hideColumnsMenu() {
		if (this.#columns_menu !== null) {
			this.#columns_menu.remove();
			this.#columns_menu = null;
		}

		if (this.#columns_button !== null && this.#columns_button.isConnected) {
			this.#columns_button.setAttribute('aria-expanded', 'false');
		}
	}

	#renderColumnsMenu() {
		const columns = this.#getColumns();
		const visible_count = columns.filter(column => !column.hidden).length;
		const list = document.createElement('ul');

		list.className = 'thm-columns-list';

		for (const column of columns) {
			const item = document.createElement('li');
			const label = document.createElement('label');
			const checkbox = document.createElement('input');

			checkbox.type = 'checkbox';
			checkbox.checked = !column.hidden;
			checkbox.dataset.name = column.name;
			// The host name column always stays, and so does the last visible column.
			checkbox.disabled = column.fixed || column.name === '' || (!column.hidden && visible_count <= 1);

			label.append(checkbox, document.createTextNode(` ${column.label}`));

			if (column.fixed) {
				label.title = t('Always shown');
			}

			item.appendChild(label);
			list.appendChild(item);
		}

		const actions = document.createElement('div');

		actions.className = 'thm-columns-actions';
		actions.appendChild(this.#makeColumnsMenuButton(t('Show all'), 'show-all'));

		if (this.#getDefaultHiddenColumns().length > 0) {
			actions.appendChild(this.#makeColumnsMenuButton(t('Reset to default'), 'reset'));
		}

		this.#columns_menu.replaceChildren(list, actions);
	}

	#makeColumnsMenuButton(label, action) {
		const button = document.createElement('button');

		button.type = 'button';
		button.className = 'btn-link';
		button.textContent = label;
		button.dataset.action = action;

		return button;
	}

	#onColumnsMenuChange(e) {
		const checkbox = e.target;

		if (!(checkbox instanceof HTMLInputElement) || checkbox.type !== 'checkbox') {
			return;
		}

		if (checkbox.checked) {
			this.#hidden_columns.delete(checkbox.dataset.name);
		}
		else {
			this.#hidden_columns.add(checkbox.dataset.name);
		}

		this.#onColumnsChanged();
	}

	#onColumnsMenuClick(e) {
		const button = e.target.closest('button[data-action]');

		if (button === null) {
			return;
		}

		this.#hidden_columns = button.dataset.action === 'reset'
			? new Set(this.#getDefaultHiddenColumns())
			: new Set();

		this.#onColumnsChanged();
	}

	#onColumnsChanged() {
		this.#saveColumns();
		this.#applyColumns();
		this.#applyFilter();

		if (this.#columns_menu !== null) {
			this.#renderColumnsMenu();
			this.#positionColumnsMenu();
		}
	}

	#positionColumnsMenu() {
		if (this.#columns_menu === null || this.#columns_button === null || !this.#columns_button.isConnected) {
			this.#hideColumnsMenu();

			return;
		}

		const anchor = this.#columns_button.getBoundingClientRect();
		const menu = this.#columns_menu.getBoundingClientRect();
		const margin = 4;

		// Right-align under the button; flip above it if there is no room below.
		const left = Math.max(margin, Math.min(anchor.right - menu.width, window.innerWidth - menu.width - margin));
		let top = anchor.bottom + margin;

		if (top + menu.height > window.innerHeight - margin && anchor.top - menu.height - margin >= margin) {
			top = anchor.top - menu.height - margin;
		}

		this.#columns_menu.style.left = `${left}px`;
		this.#columns_menu.style.top = `${Math.max(margin, top)}px`;
	}

	onDeactivate() {
		this.#hidePreview();
		this.#hideColumnsMenu();

		return super.onDeactivate();
	}

	onDestroy() {
		this.#hidePreview();
		this.#hideColumnsMenu();

		if (this.#doc_listeners !== null) {
			document.removeEventListener('pointerdown', this.#doc_listeners.pointerdown);
			document.removeEventListener('keydown', this.#doc_listeners.keydown);
			document.removeEventListener('scroll', this.#doc_listeners.scroll, true);
			window.removeEventListener('resize', this.#doc_listeners.scroll);
			this.#doc_listeners = null;
		}

		return super.onDestroy();
	}

	#initDocumentListeners() {
		if (this.#doc_listeners !== null) {
			return;
		}

		this.#doc_listeners = {
			keydown: e => {
				if (e.key === 'Escape' && this.#preview !== null) {
					this.#hidePreview();
				}

				if (e.key === 'Escape' && this.#columns_menu !== null) {
					this.#hideColumnsMenu();
					this.#columns_button?.focus();
				}
			},
			scroll: e => {
				// Close on any scroll except scrolling inside the popup itself.
				if (this.#preview !== null && !(e.target instanceof Node && this.#preview.contains(e.target))) {
					this.#hidePreview();
				}

				if (this.#columns_menu !== null && !(e.target instanceof Node && this.#columns_menu.contains(e.target))) {
					this.#hideColumnsMenu();
				}
			}
		};

		// Touch: tapping anywhere outside the popup and its cell closes it.
		this.#doc_listeners.pointerdown = e => {
			if (this.#preview !== null && e.target instanceof Node && !this.#preview.contains(e.target)
					&& (this.#preview_target === null || !this.#preview_target.contains(e.target))) {
				this.#hidePreview();
			}

			if (this.#columns_menu !== null && e.target instanceof Node && !this.#columns_menu.contains(e.target)
					&& (this.#columns_button === null || !this.#columns_button.contains(e.target))) {
				this.#hideColumnsMenu();
			}
		};

		document.addEventListener('pointerdown', this.#doc_listeners.pointerdown);
		document.addEventListener('keydown', this.#doc_listeners.keydown);
		document.addEventListener('scroll', this.#doc_listeners.scroll, true);
		window.addEventListener('resize', this.#doc_listeners.scroll);
	}

	/**
	 * Capture-phase click handler: touch "tap to preview, tap again to open", and navigation for whole-cell
	 * click targets (sparkline / bar gauge cells) that carry data-href.
	 */
	#onTableClickCapture(e) {
		const preview_target = e.target.closest('[data-preview-itemid]');

		if (this.#last_pointer_type === 'touch' && preview_target !== null
				&& this.#table_body.contains(preview_target) && this.#preview_target !== preview_target) {
			e.preventDefault();
			e.stopPropagation();
			this.#showPreview(preview_target);

			return;
		}

		// A real click goes straight through; drop the preview so it doesn't sit over the menu / next page.
		if (preview_target !== null) {
			this.#hidePreview();
		}

		const cell = e.target.closest('td[data-href]');

		if (cell !== null && e.target.closest('a, button') === null) {
			e.stopPropagation();
			this.#hidePreview();

			if (e.ctrlKey || e.metaKey || e.button === 1) {
				window.open(cell.dataset.href, '_blank', 'noopener');
			}
			else {
				window.location.href = cell.dataset.href;
			}
		}
	}

	#onPointerOver(e) {
		if (e.pointerType === 'touch') {
			return;
		}

		const target = e.target.closest('[data-preview-itemid]');

		if (target === null || !this.#table_body.contains(target)) {
			return;
		}

		clearTimeout(this.#preview_hide_timer);

		if (this.#preview_target === target) {
			return;
		}

		clearTimeout(this.#preview_show_timer);
		this.#preview_show_timer = setTimeout(() => this.#showPreview(target), 300);
	}

	#onPointerOut(e) {
		if (e.pointerType === 'touch') {
			return;
		}

		const target = e.target.closest('[data-preview-itemid]');

		if (target === null || (e.relatedTarget instanceof Node && target.contains(e.relatedTarget))) {
			return;
		}

		clearTimeout(this.#preview_show_timer);
		this.#scheduleHide();
	}

	#scheduleHide() {
		clearTimeout(this.#preview_hide_timer);
		this.#preview_hide_timer = setTimeout(() => this.#hidePreview(), 250);
	}

	#hidePreview() {
		clearTimeout(this.#preview_show_timer);
		clearTimeout(this.#preview_hide_timer);

		if (this.#preview_abort !== null) {
			this.#preview_abort.abort();
			this.#preview_abort = null;
		}

		if (this.#preview !== null) {
			this.#preview.remove();
			this.#preview = null;
		}

		this.#preview_target = null;
	}

	#showPreview(target) {
		this.#hidePreview();

		const default_period = parseInt(this.#table_body.dataset.hoverPeriod || '86400', 10);

		this.#preview_target = target;
		this.#preview_period = this.#preview_period ?? default_period;

		const popup = document.createElement('div');

		popup.className = 'overlay-dialogue thm-preview';
		popup.setAttribute('role', 'dialog');
		popup.addEventListener('pointerenter', () => clearTimeout(this.#preview_hide_timer));
		popup.addEventListener('pointerleave', e => {
			if (e.pointerType !== 'touch') {
				this.#scheduleHide();
			}
		});

		this.#preview = popup;
		document.body.appendChild(popup);

		this.#renderPreview(target.dataset.previewItemid);
	}

	#renderPreview(itemid) {
		const popup = this.#preview;
		const period = this.#preview_period;
		const cache_key = `${itemid}:${period}`;

		popup.classList.add('is-loading');
		this.#positionPreview();

		const cached = this.#preview_cache.get(cache_key);
		const request = cached !== undefined
			? Promise.resolve(cached)
			: (() => {
				const curl = new Curl('zabbix.php');

				curl.setArgument('action', 'widget.tophostsmonzphere.item.preview');
				curl.setArgument('itemid', itemid);
				curl.setArgument('period', period);
				curl.setArgument('width', 340);

				this.#preview_abort = new AbortController();

				return fetch(curl.getUrl(), {signal: this.#preview_abort.signal})
					.then(response => response.json())
					.then(data => {
						if ('error' in data) {
							throw new Error(data.error.messages.join('\n'));
						}

						this.#preview_cache.set(cache_key, data);

						return data;
					});
			})();

		request
			.then(data => {
				if (this.#preview !== popup) {
					return;
				}

				popup.classList.remove('is-loading');
				popup.replaceChildren(this.#buildPreview(data, itemid));
				this.#positionPreview();
			})
			.catch(error => {
				if (error.name === 'AbortError' || this.#preview !== popup) {
					return;
				}

				popup.classList.remove('is-loading');
				popup.textContent = error.message || t('Empty value.');
			});
	}

	#buildPreview(data, itemid) {
		const fragment = document.createDocumentFragment();
		const el = (tag, class_name, text) => {
			const node = document.createElement(tag);

			if (class_name) {
				node.className = class_name;
			}

			if (text !== undefined) {
				node.textContent = text;
			}

			return node;
		};

		const head = el('div', 'thm-preview-head');
		const title = el('div', 'thm-preview-title', `${data.host} · ${data.name}`);

		title.title = title.textContent;
		head.append(title, el('div', 'thm-preview-value', data.last !== '' ? data.last : '—'));

		const graph = el('div', 'thm-preview-graph');
		const open_link = el('a', ZBX_STYLE_LINK_ACTION, t('Open graph'));

		open_link.href = data.graph_url;
		graph.append(this.#buildSparkSvg(data.points, 340, 110));

		const stats = el('div', 'thm-preview-stats');

		if (data.points.length > 0) {
			for (const [label, value] of [['min', data.min], ['avg', data.avg], ['max', data.max]]) {
				const stat = el('span');

				stat.append(el('span', ZBX_STYLE_GREY, `${label} `), document.createTextNode(value));
				stats.append(stat);
			}
		}
		else {
			stats.append(el('span', ZBX_STYLE_GREY, t('No data.')));
		}

		const foot = el('div', 'thm-preview-foot');
		const periods = el('div', 'thm-preview-periods');

		for (const [seconds, label] of [[3600, '1h'], [86400, '24h'], [604800, '7d']]) {
			const button = el('button', ZBX_STYLE_BTN_LINK, label);

			button.type = 'button';

			if (seconds === data.period) {
				button.classList.add('is-active');
				button.setAttribute('aria-pressed', 'true');
			}

			button.addEventListener('click', e => {
				e.stopPropagation();
				this.#preview_period = seconds;
				this.#renderPreview(itemid);
			});
			periods.append(button);
		}

		const values_link = el('a', ZBX_STYLE_LINK_ACTION, t('History'));

		values_link.href = data.values_url;

		const links = el('div', 'thm-preview-links');

		links.append(open_link, values_link);
		foot.append(periods, links);
		fragment.append(head, graph, stats, foot);

		// Draw the line in the theme's link colour.
		requestAnimationFrame(() => {
			graph.style.color = getComputedStyle(open_link).color;
		});

		return fragment;
	}

	#buildSparkSvg(points, width, height) {
		const svg_ns = 'http://www.w3.org/2000/svg';
		const svg = document.createElementNS(svg_ns, 'svg');

		svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
		svg.setAttribute('width', width);
		svg.setAttribute('height', height);
		svg.setAttribute('preserveAspectRatio', 'none');

		const values = points.filter(([, value]) => value !== null);

		if (values.length === 0) {
			return svg;
		}

		const ts_min = points[0][0];
		const ts_max = points[points.length - 1][0];
		let v_min = Math.min(...values.map(([, value]) => value));
		let v_max = Math.max(...values.map(([, value]) => value));

		if (v_min === v_max) {
			v_min -= 1;
			v_max += 1;
		}

		const pad = 4;
		const x = ts => ts_max === ts_min ? width / 2 : (ts - ts_min) / (ts_max - ts_min) * width;
		const y = value => pad + (1 - (value - v_min) / (v_max - v_min)) * (height - pad * 2);

		let line = '';
		let area = '';
		let segment = [];

		const flush = () => {
			if (segment.length === 0) {
				return;
			}

			const path = segment.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`)
				.join('');

			line += path;
			area += `${path}L${segment[segment.length - 1][0].toFixed(1)},${height}`
				+ `L${segment[0][0].toFixed(1)},${height}Z`;
			segment = [];
		};

		for (const [ts, value] of points) {
			if (value === null) {
				flush();
			}
			else {
				segment.push([x(ts), y(value)]);
			}
		}

		flush();

		const area_path = document.createElementNS(svg_ns, 'path');

		area_path.setAttribute('d', area);
		area_path.setAttribute('class', 'thm-preview-area');

		const line_path = document.createElementNS(svg_ns, 'path');

		line_path.setAttribute('d', line);
		line_path.setAttribute('class', 'thm-preview-line');

		svg.append(area_path, line_path);

		return svg;
	}

	#positionPreview() {
		if (this.#preview === null || this.#preview_target === null) {
			return;
		}

		const margin = 8;
		const rect = this.#preview_target.getBoundingClientRect();
		const popup_rect = this.#preview.getBoundingClientRect();

		// Prefer the right of the cell; flip left near the edge, then clamp to the viewport.
		let left = rect.right + margin;

		if (left + popup_rect.width > window.innerWidth - margin) {
			left = rect.left - popup_rect.width - margin;
		}

		left = Math.max(margin, Math.min(left, window.innerWidth - popup_rect.width - margin));

		// Align with the cell top; flip up near the bottom edge.
		let top = rect.top - 8;

		if (top + popup_rect.height > window.innerHeight - margin) {
			top = rect.bottom - popup_rect.height;
		}

		top = Math.max(margin, Math.min(top, window.innerHeight - popup_rect.height - margin));

		this.#preview.style.left = `${Math.round(left)}px`;
		this.#preview.style.top = `${Math.round(top)}px`;
	}

	#makeUrls() {
		const urls = [];

		this.#binary_buttons.clear();

		for (const button of this.#table_body.querySelectorAll('.js-show-binary')) {
			const cell = button.closest('td');
			const curl = new Curl('zabbix.php');

			curl.setArgument('action', 'widget.tophostsmonzphere.value.check');
			curl.setArgument('itemid', cell.dataset.itemid);

			if (button.classList.contains('btn-thumbnail')) {
				curl.setArgument('show_thumbnail', 1);
			}

			const [clock, ns] = cell.dataset.clock.split('.');
			curl.setArgument('clock', clock);
			curl.setArgument('ns', ns);

			const url = curl.getUrl();

			this.#binary_buttons.set(button, {url, clock, ns,
				itemid: cell.dataset.itemid,
				alt: cell.dataset.alt
			});

			urls.push(url);
		}

		return [...new Set(urls)];
	}

	#loadThumbnails(urls) {
		const fetchValue = url => {
			const binary_data = this.#binary_data_cache.get(url);
			const buttons = [...this.#binary_buttons]
				.filter(([_, value]) => value.url === url)
				.map(([button]) => button);

			return new Promise((resolve, reject) => {
				if (binary_data !== undefined) {
					resolve(binary_data);
				}
				else {
					buttons.forEach(button => button.classList.add('is-loading', 'is-loading-fadein'));

					fetch(url, {signal: this.#abort_controller.signal})
						.then(response => response.json())
						.then(response => {
							if ('error' in response) {
								throw {error: response.error};
							}

							resolve(response);
						})
						.catch(exception => {
							reject(exception);
						});
				}
			})
				.then(binary_data => {
					this.#binary_data_cache.set(url, binary_data);

					switch (binary_data.type) {
						case CWidgetTopHostsMonzphere.VALUE_TYPE_IMAGE:
							if ('thumbnail' in binary_data) {
								this.#makeThumbnailButton(buttons, binary_data);
							}
							else {
								this.#makeBinaryButton(buttons, binary_data);
							}
							break;

						case CWidgetTopHostsMonzphere.VALUE_TYPE_RAW:
							this.#makeBinaryButton(buttons, binary_data);
							break;

						default:
							buttons.forEach(button => button.disabled = true);
					}
				})
				.catch(exception => {
					console.log('Could not load thumbnail', exception);
				})
				.finally(() => {
					buttons.forEach(button => button.classList.remove('is-loading', 'is-loading-fadein'));
				});
		}

		this.#abort_controller = new AbortController();

		for (const url of this.#binary_data_cache.keys()) {
			if (!urls.includes(url)) {
				this.#binary_data_cache.delete(url);
			}
		}

		this.#thumbnail_loader = Promise.all(urls.map(url => fetchValue(url)));
	}

	#makeBinaryButton(buttons, binary_data) {
		for (const button of buttons) {
			button.classList.add(ZBX_STYLE_BTN_LINK);

			switch (binary_data.type) {
				case CWidgetTopHostsMonzphere.VALUE_TYPE_IMAGE:
					const img = document.createElement('img');
					img.alt = button.dataset.alt;

					this.#addHintbox(button, img);
					break;

				case CWidgetTopHostsMonzphere.VALUE_TYPE_RAW:
					const curl = this.#getHintboxHtmlCUrl(button);
					curl.setArgument('action', 'widget.tophostsmonzphere.binary_value.get');

					this.#addHintbox(button, '', curl);
					break;

				default:
					binary_data.button.disabled = true;
			}
		}
	}

	#makeThumbnailButton(buttons, binary_data) {
		for (const button of buttons) {
			button.style.setProperty('--thumbnail', `url(data:image/png;base64,${binary_data.thumbnail})`);

			const img = document.createElement('img');
			img.alt = button.dataset.alt;
			img.src = '#';

			this.#addHintbox(button, img);
		}
	}

	#getHintboxHtmlCUrl(button) {
		const curl = new Curl('zabbix.php');
		const value = this.#binary_buttons.get(button);

		curl.setArgument('itemid', value.itemid);
		curl.setArgument('clock', value.clock);
		curl.setArgument('ns', value.ns);

		return curl;
	}

	#addHintbox(button, content, curl = null) {
		button.dataset.hintbox = '1';
		button.dataset.hintboxStatic = '1';
		button.dataset.hintboxClass = 'dashboard-widget-tophosts-hintbox' + (content === '' ? ' nowrap' : '');

		if (content instanceof HTMLImageElement) {
			button.addEventListener('onShowHint.hintBox', e => {
				const hint_box = e.target.hintBoxItem[0];
				const container = hint_box.querySelector('.dashboard-widget-tophosts-hintbox');

				hint_box.classList.add('dashboard-widget-tophosts-hintbox-image');

				const curl = this.#getHintboxHtmlCUrl(button);

				curl.setArgument('action', 'widget.tophostsmonzphere.image_value.get');
				content.src = curl.getUrl();
				container.innerHTML = '';
				container.append(content);

				if (!content.complete) {
					hint_box.classList.add('is-loading');

					content.addEventListener('load', () => {
						hint_box.classList.remove('is-loading');
					});

					content.addEventListener('error', () => {
						hint_box.classList.remove('is-loading');

						container.text = t('Image loading error.');
					});
				}
			});
		}
		else {
			if (curl !== null) {
				button.dataset.hintboxHtml = '';
				button.dataset.hintboxPreload = JSON.stringify({action: curl.args.action, data: curl.args});
			}
			else {
				button.dataset.hintboxHtml = content || t('Empty value.');
			}
		}
	}
}
