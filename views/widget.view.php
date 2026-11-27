<?php declare(strict_types = 0);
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


/**
 * Top hosts Monzphere widget view.
 *
 * Based on the stock Zabbix 8.0 Top hosts view, with these additions:
 *  - sortable column headers (each logical column's first cell carries data-sort-column / data-sort-value);
 *  - optional filter box above the table;
 *  - item value cells (text, bar, indicators, sparkline) click through to the item's graph (numeric) or values
 *    table (text), or open the standard item context menu, depending on the widget's "value_click" field;
 *  - numeric value cells carry data-preview-itemid for the hover graph preview (field "hover_graph");
 *  - text columns whose resolved value is an http(s) URL render as new-tab links (field "url_links").
 *
 * Helper functions are prefixed with "thm" so they can never clash with the stock widget's global helpers.
 *
 * @var CView $this
 * @var array $data
 */

use Modules\TopHostsMonzphere\Widget;

use Modules\TopHostsMonzphere\Includes\CWidgetFieldColumnsList;

$table = (new CTableInfo())
	->addClass($data['show_thumbnail'] ? 'show-thumbnail' : null)
	->addClass('thm-table')
	->setAttribute('data-hover-period', $data['monzphere']['hover_period'] ?? Widget::DEFAULT_HOVER_PERIOD);

if ($data['error'] !== null) {
	$table->setNoDataMessage($data['error']);
}
else {
	$header = [];

	foreach ($data['configuration'] as $column_index => $column_config) {
		if (thmShouldUseDoubleColumnHeader($column_config)) {
			$col_header = (new CColHeader(
				(new CSpan($column_config['name']))
					->setTitle($column_config['name'])
			))->setColSpan(2);
		}
		else {
			$col_header = new CColHeader($column_config['name']);
		}

		$header[] = $col_header
			->addClass('sortable-monzphere')
			->setAttribute('data-column', $column_index)
			->setAttribute('data-thm-col', $column_index)
			->setAttribute('data-name', $column_config['name'])
			->setAttribute('data-thm-fixed',
				$column_config['data'] == CWidgetFieldColumnsList::DATA_HOST_NAME ? '1' : null
			)
			->setAttribute('title', _('Click to sort'));
	}

	$table->setHeader($header);

	$backurl = (new CUrl('zabbix.php'))
		->setArgument('action', 'dashboard.view')
		->getUrl();

	$options = $data['monzphere'];

	foreach ($data['rows'] as ['columns' => $columns, 'context' => $context]) {
		$row = [];
		$is_empty_row = true;

		foreach ($columns as $i => $column) {
			$column_config = $data['configuration'][$i];
			$first_cell = count($row);

			if ($column === null) {
				$cell = new CCol('');

				if (thmShouldUseDoubleColumnHeader($column_config)) {
					$cell->setColSpan(2);
				}

				$row[] = thmSortable($cell, $i, '')->setAttribute('data-thm-col', $i);

				continue;
			}

			$is_empty_row = false;
			$color = $column_config['base_color'];

			// Create each column's cell display according to configuration and value type.
			switch ($column_config['data']) {
				case CWidgetFieldColumnsList::DATA_HOST_NAME:
					$row[] = thmSortable((new CCol(
						(new CLinkAction($column['value']))->setMenuPopup(CMenuPopupHelper::getHost($column['hostid']))
					))
						->setAttribute('bgcolor', $color !== '' ? '#'.$color : null)
						->addItem($column['maintenance_status'] == HOST_MAINTENANCE_STATUS_ON
							? makeMaintenanceIcon($column['maintenance_type'], $column['maintenance_name'],
								$column['maintenance_description']
							)
							: null
						), $i, (string) $column['value']);

					break;

				case CWidgetFieldColumnsList::DATA_TEXT:
					$row[] = thmSortable((new CCol(thmMakeTextValue((string) $column['value'], $options['url_links'])))
						->setAttribute('bgcolor', $color !== '' ? '#'.$color : null), $i, (string) $column['value']);

					break;

				case CWidgetFieldColumnsList::DATA_ITEM_VALUE:
					if (array_key_exists('thresholds', $column_config) && array_key_exists('value', $column)
							&& ($column_config['display'] == CWidgetFieldColumnsList::DISPLAY_AS_IS
								|| $column_config['display'] == CWidgetFieldColumnsList::DISPLAY_SPARKLINE)
							) {
						$is_numeric_data = in_array($column['item']['value_type'],
							[ITEM_VALUE_TYPE_FLOAT, ITEM_VALUE_TYPE_UINT64]
						) || CAggFunctionData::isNumericResult($column_config['aggregate_function']);

						if ($is_numeric_data) {
							foreach ($column_config['thresholds'] as $threshold) {
								$threshold_value = $column['is_binary_units']
									? $threshold['threshold_binary']
									: $threshold['threshold'];

								if ($column['value'] < $threshold_value) {
									break;
								}

								$color = $threshold['color'];
							}
						}
					}

					$formatted_value = thmGetFormattedValue($column, $column_config);
					$sort_value = thmGetSortValue($column, $formatted_value);
					$click = thmGetClick($column, $options, $backurl);

					$hintbox_value = $column['item']['value_type'] == ITEM_VALUE_TYPE_JSON
						? (new CTrim($column['value'] ?? '', ZBX_HINTBOX_HTML_LIMIT)) : ($column['value'] ?? '');

					if ($column_config['display_value_as'] == CWidgetFieldColumnsList::DISPLAY_VALUE_AS_BINARY) {
						// Binary columns keep the stock "Show" button (hintbox / thumbnail) behaviour.
						if ($column['item']['value_type'] == ITEM_VALUE_TYPE_BINARY
								&& $column_config['aggregate_function'] != AGGREGATE_COUNT) {
							$row[] = thmSortable((new CCol(
								thmCreateBinaryShowButton($column_config['name'], $column_config['show_thumbnail'])
							))
								->setAttribute('bgcolor', $color !== '' ? '#'.$color : null)
								->setAttribute('data-itemid', $column['item']['itemid'])
								->setAttribute('data-clock', $column['value']['clock'].'.'.$column['value']['ns'])
								->setColSpan(2), $i, '');
						}
						else {
							$value = $column_config['aggregate_function'] == AGGREGATE_COUNT
								? $column['value']
								: base64_encode($column['value']);

							$row[] = thmSortable((new CCol(
								thmCreateNonBinaryShowButton($column_config['name'])
							))
								->setAttribute('bgcolor', $color !== '' ? '#'.$color : null)
								->setHint(
									(new CDiv($value))->addClass(ZBX_STYLE_HINTBOX_WRAP)
								)
								->setColSpan(2), $i, '');
						}
					}
					elseif ($column_config['display_value_as'] == CWidgetFieldColumnsList::DISPLAY_VALUE_AS_TEXT) {
						if (array_key_exists('highlights', $column_config)) {
							$value_to_check = $column['item']['value_type'] == ITEM_VALUE_TYPE_BINARY
								|| $column['item']['value_type'] == ITEM_VALUE_TYPE_JSON
									? $column['value']
									: $formatted_value;

							foreach ($column_config['highlights'] as $highlight) {
								if (@preg_match('/'.CRegexHelper::handleSlashEscaping($highlight['pattern']).'/',
										$value_to_check)) {
									$color = $highlight['color'];
									break;
								}
							}
						}

						$row[] = thmSortable(
							thmCreateTextColumn($formatted_value, $hintbox_value, $color, $click, true),
							$i, $sort_value
						);
					}
					elseif ($column_config['display'] == CWidgetFieldColumnsList::DISPLAY_AS_IS) {
						$row[] = thmSortable(thmCreateTextColumn($formatted_value, $hintbox_value, $color, $click),
							$i, $sort_value
						);
					}
					elseif ($column_config['display'] == CWidgetFieldColumnsList::DISPLAY_SPARKLINE) {
						$row[] = thmSortable(thmWithClick(new CCol((new CSparkline())
							->setHeight(20)
							->setColor('#'.$column_config['sparkline']['color'])
							->setLineWidth($column_config['sparkline']['width'])
							->setFill($column_config['sparkline']['fill'])
							->setValue($column['sparkline_value'] ?? [])
							->setTimePeriodFrom($column_config['sparkline']['time_period']['from_ts'])
							->setTimePeriodTo($column_config['sparkline']['time_period']['to_ts'])
						), $click), $i, $sort_value);
						$row[] = thmCreateTextColumn($formatted_value, $hintbox_value ?? '', $color, $click)
							->addStyle('width: 0;')
							->addClass(ZBX_STYLE_NOWRAP);
					}
					else {
						$bar_gauge = thmCreateBarGauge($column, $column_config, $color);

						$row[] = thmSortable(thmWithClick(new CCol($bar_gauge), $click), $i, $sort_value);
						$row[] = (new CCol())
							->addStyle('width: 0;')
							->addItem(
								thmMakeValueElement($formatted_value, $column['value'] ?? '', $click)
									->addClass(ZBX_STYLE_NOWRAP)
							);
					}

					break;
			}

			// Tag every cell of this logical column (double columns have two) for the column show/hide menu.
			for ($k = $first_cell, $n = count($row); $k < $n; $k++) {
				$row[$k]->setAttribute('data-thm-col', $i);
			}
		}

		if (!$is_empty_row) {
			$table->addRow(
				(new CRow($row))->setAttribute('data-hostid', $context['hostid'])
			);
		}
	}
}

$toolbar = null;

$show_filter = (bool) $data['monzphere']['show_filter'];
$column_toggle = (bool) ($data['monzphere']['column_toggle'] ?? 1);

if ($data['error'] === null && $data['rows']) {
	// Default hidden columns (comma-separated names); the client applies them unless the viewer has chosen otherwise.
	$hidden_default = array_values(array_filter(array_map('trim',
		explode(',', $data['monzphere']['hidden_columns'] ?? '')
	), 'strlen'));
	$table->setAttribute('data-hidden-default', json_encode($hidden_default));

	// Per-user column choice (Zabbix user profile) - only for a saved widget; otherwise the browser keeps it.
	if (($data['monzphere']['widgetid'] ?? null) !== null) {
		$table->setAttribute('data-columns-profile', '1');
		$table->setAttribute('data-columns-saved', json_encode($data['monzphere']['saved_columns'] ?? null));
		$table->setAttribute('data-columns-csrf', CCsrfTokenHelper::get('widget.tophostsmonzphere.columns.update'));
	}

	if ($show_filter || $column_toggle) {
		$toolbar = (new CDiv([
			$show_filter
				? (new CTag('input', false))
					->setAttribute('type', 'search')
					->setAttribute('placeholder', _('Filter rows'))
					->setAttribute('aria-label', _('Filter rows'))
					->setAttribute('autocomplete', 'off')
					->addClass('js-thm-filter')
				: null,
			$show_filter ? (new CSpan())->addClass('js-thm-count')->addClass(ZBX_STYLE_GREY) : null,
			$column_toggle
				? (new CButton(null, _('Columns')))
					->addClass(ZBX_STYLE_BTN_ALT)
					->addClass('thm-columns-btn')
					->addClass('js-thm-columns')
					->setAttribute('aria-haspopup', 'true')
					->setAttribute('aria-expanded', 'false')
				: null
		]))->addClass('thm-toolbar');

		$table->addClass('thm-has-toolbar');
	}
}

(new CWidgetView($data))
	->addItem($toolbar)
	->addItem($table)
	->show();

function thmShouldUseDoubleColumnHeader(array $column_config): bool {
	return $column_config['data'] == CWidgetFieldColumnsList::DATA_ITEM_VALUE
		&& ($column_config['display_value_as'] == CWidgetFieldColumnsList::DISPLAY_VALUE_AS_BINARY
			|| ($column_config['display_value_as'] == CWidgetFieldColumnsList::DISPLAY_VALUE_AS_NUMERIC
				&& $column_config['display'] != CWidgetFieldColumnsList::DISPLAY_AS_IS));
}

/**
 * Mark the first cell of a logical column so the client-side sorter can find its value without parsing markup.
 */
function thmSortable(CCol $cell, int $column_index, string $sort_value): CCol {
	return $cell
		->setAttribute('data-sort-column', $column_index)
		->setAttribute('data-sort-value', $sort_value);
}

/**
 * Raw value used for sorting: the unformatted number for numeric results, otherwise the formatted text.
 */
function thmGetSortValue(array $column, string $formatted_value): string {
	if (!array_key_exists('value', $column)) {
		return '';
	}

	if (is_numeric($column['value'])) {
		return (string) $column['value'];
	}

	return $formatted_value;
}

/**
 * Click-through configuration for an item value cell, or null for binary values (they keep the stock "Show" button).
 *
 * value_click = 0: link straight to history.php - graph for numeric items, values table otherwise.
 * value_click = 1: standard item context menu (Graph / Values / Latest data / ...), as in the stock Top items widget.
 * The hover preview is only offered for numeric items.
 */
function thmGetClick(array $column, array $options, string $backurl): ?array {
	if (!array_key_exists('item', $column) || !array_key_exists('itemid', $column['item'])
			|| $column['item']['value_type'] == ITEM_VALUE_TYPE_BINARY) {
		return null;
	}

	$itemid = $column['item']['itemid'];
	$is_numeric = in_array($column['item']['value_type'], [ITEM_VALUE_TYPE_FLOAT, ITEM_VALUE_TYPE_UINT64]);

	$click = [
		'itemid' => $itemid,
		'preview' => $options['hover_graph'] && $is_numeric,
		'menu' => null,
		'url' => null
	];

	if ($options['value_click'] == Widget::VALUE_CLICK_MENU) {
		$click['menu'] = CMenuPopupHelper::getItem([
			'itemid' => $itemid,
			'context' => 'host',
			'backurl' => $backurl
		]);
	}
	else {
		$click['url'] = (new CUrl('history.php'))
			->setArgument('action', $is_numeric ? 'showgraph' : 'showvalues')
			->setArgument('itemids', [$itemid])
			->getUrl();
	}

	return $click;
}

function thmApplyClick(CTag $element, array $click): CTag {
	if ($click['menu'] !== null) {
		$element->setMenuPopup($click['menu']);
	}

	if ($click['preview']) {
		$element->setAttribute('data-preview-itemid', $click['itemid']);
	}

	return $element;
}

/**
 * Whole-cell click target (sparkline / bar gauge cells).
 */
function thmWithClick(CCol $cell, ?array $click): CCol {
	if ($click === null) {
		return $cell;
	}

	if ($click['url'] !== null) {
		$cell->setAttribute('data-href', $click['url']);
	}

	return thmApplyClick($cell, $click)
		->addClass(ZBX_STYLE_CURSOR_POINTER)
		->addClass('js-thm-click');
}

/**
 * Value element: a link (graph / values page, or item menu) with the full value as tooltip,
 * otherwise the stock div with a click hintbox.
 *
 * @param string|CTag  $formatted_value
 * @param string|CTrim $hint_value
 */
function thmMakeValueElement($formatted_value, $hint_value, ?array $click, bool $raw_data = false): CTag {
	if ($click !== null) {
		$link = $click['url'] !== null
			? (new CLink($formatted_value, $click['url']))->addClass(ZBX_STYLE_LINK_ACTION)
			: new CLinkAction($formatted_value);

		thmApplyClick($link, $click);

		// JSON values arrive as a CTrim element; a plain-string tooltip is only set for scalar values.
		if (!($hint_value instanceof CTag)) {
			$link->setTitle(mb_substr((string) $hint_value, 0, ZBX_HINTBOX_HTML_LIMIT));
		}

		return $link;
	}

	$hint = is_string($hint_value) || is_numeric($hint_value) ? new CDiv($hint_value) : $hint_value;

	if ($raw_data) {
		$hint->addClass(ZBX_STYLE_HINTBOX_RAW_DATA);
	}

	return (new CDiv($formatted_value))->setHint($hint->addClass(ZBX_STYLE_HINTBOX_WRAP));
}

/**
 * Text column value: rendered as a new-tab link when it is a plain http(s) URL (e.g. text "http://{HOST.IP}").
 *
 * @return string|CLink
 */
function thmMakeTextValue(string $value, int $url_links) {
	if ($url_links && preg_match('~^https?://[^\s<>"]+$~i', $value)) {
		// Show the URL without its scheme / trailing slash, e.g. "http://10.1.2.3/" -> "10.1.2.3".
		$label = rtrim(preg_replace('~^https?://~i', '', $value), '/');

		return (new CLink($label, $value))
			->setTitle($value)
			->setTarget('_blank')
			->setAttribute('rel', 'noopener noreferrer');
	}

	return $value;
}

function thmGetFormattedValue(array $column, array $column_config): string {
	if (!array_key_exists('value', $column)) {
		return '';
	}

	if (in_array($column['item']['value_type'], [ITEM_VALUE_TYPE_FLOAT, ITEM_VALUE_TYPE_UINT64])) {
		return formatAggregatedHistoryValue($column['value'], $column['item'], $column_config['aggregate_function'],
			false, true, [
				'decimals' => $column_config['decimal_places'],
				'decimals_exact' => true,
				'small_scientific' => false,
				'zero_as_zero' => false
			]
		);
	}

	if ($column['item']['value_type'] != ITEM_VALUE_TYPE_BINARY) {
		return formatAggregatedHistoryValue($column['value'], $column['item'], $column_config['aggregate_function']);
	}

	if ($column_config['display_value_as'] != CWidgetFieldColumnsList::DISPLAY_VALUE_AS_BINARY) {
		return substr($column['value'], 0, Widget::TEXT_MAX_LENGTH).
			(strlen($column['value']) > Widget::TEXT_MAX_LENGTH ? '...' : '');
	}

	return '';
}

function thmCreateBinaryShowButton(string $column_name, bool $show_thumbnail = false): CButton {
	return (new CButton(null, _('Show')))
		->addClass($show_thumbnail ? 'btn-thumbnail' : ZBX_STYLE_BTN_LINK)
		->addClass('js-show-binary')
		->setAttribute('data-alt', $column_name);
}

function thmCreateNonBinaryShowButton(string $column_name): CButton {
	return (new CButton(null, _('Show')))
		->addClass(ZBX_STYLE_BTN_LINK)
		->setAttribute('data-alt', $column_name);
}

function thmCreateTextColumn(string $formatted_value, string|CTrim $hint_value, string $color, ?array $click,
		bool $raw_data = false): CCol {
	return (new CCol())
		->setAttribute('bgcolor', $color !== '' ? '#'.$color : null)
		->addItem(thmMakeValueElement($formatted_value, $hint_value, $click, $raw_data));
}

function thmCreateBarGauge(array $column, array $column_config, string $color): CBarGauge {
	$bar_gauge = (new CBarGauge())
		->setValue($column['value'])
		->setAttribute('fill', $color !== '' ? '#'.$color : Widget::DEFAULT_FILL)
		->setAttribute('min', $column['is_binary_units'] ? $column_config['min_binary'] : $column_config['min'])
		->setAttribute('max', $column['is_binary_units'] ? $column_config['max_binary'] : $column_config['max']);

	if ($column_config['display'] == CWidgetFieldColumnsList::DISPLAY_BAR) {
		$bar_gauge->setAttribute('solid', 1);
	}

	if (array_key_exists('thresholds', $column_config)) {
		foreach ($column_config['thresholds'] as $threshold) {
			$threshold_value = $column['is_binary_units'] ? $threshold['threshold_binary'] : $threshold['threshold'];

			$bar_gauge->addThreshold($threshold_value, '#'.$threshold['color']);
		}
	}

	return $bar_gauge;
}
