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


namespace Modules\TopHostsMonzphere\Includes;

use Modules\TopHostsMonzphere\Widget;

use Zabbix\Widgets\{
	CWidgetField,
	CWidgetForm
};

use Zabbix\Widgets\Fields\{
	CWidgetFieldCheckBox,
	CWidgetFieldIntegerBox,
	CWidgetFieldMultiSelectGroup,
	CWidgetFieldMultiSelectHost,
	CWidgetFieldMultiSelectOverrideHost,
	CWidgetFieldRadioButtonList,
	CWidgetFieldSelect,
	CWidgetFieldTags,
	CWidgetFieldTextBox
};

/**
 * Top hosts data widget form.
 */
class WidgetForm extends CWidgetForm {

	private const DEFAULT_ORDER_COLUMN = 0;

	private array $field_column_values = [];

	protected function normalizeValues(array $values): array {
		$values = parent::normalizeValues($values);

		// Backward compatibility: some 7.0-era Top hosts configurations stored the column item as an array
		// ("columns.N.items.0"). Zabbix 7.4 / 8.0 use the plain string "columns.N.item".
		if (array_key_exists('columns', $values) && is_array($values['columns'])) {
			foreach ($values['columns'] as $column_index => $column) {
				if (!is_array($column) || !array_key_exists('items', $column)) {
					continue;
				}

				if (!array_key_exists('item', $column) && is_array($column['items']) && $column['items']) {
					$values['columns'][$column_index]['item'] = (string) reset($column['items']);
				}

				unset($values['columns'][$column_index]['items']);
			}
		}

		if (array_key_exists('columnsthresholds', $values)) {
			foreach ($values['columnsthresholds'] as $column_index => $fields) {
				$values['columns'][$column_index]['thresholds'] = [];

				foreach ($fields as $field_key => $field_values) {
					foreach ($field_values as $value_index => $value) {
						$values['columns'][$column_index]['thresholds'][$value_index][$field_key] = $value;
					}
				}
			}
		}

		// Apply sortable changes to data.
		if (array_key_exists('sortorder', $values)) {
			if (array_key_exists('column', $values) && array_key_exists('columns', $values['sortorder'])) {
				// Fix selected column index when columns were sorted.
				$values['column'] = array_search($values['column'], $values['sortorder']['columns'], true);
			}

			foreach ($values['sortorder'] as $key => $sortorder) {
				if (!array_key_exists($key, $values)) {
					continue;
				}

				$sorted = [];

				foreach ($sortorder as $index) {
					$sorted[] = $values[$key][$index];
				}

				$values[$key] = $sorted;
			}
		}

		if (array_key_exists('columns', $values)) {
			foreach ($values['columns'] as $key => $value) {
				$value['name'] = trim($value['name']);

				switch ($value['data']) {
					case CWidgetFieldColumnsList::DATA_ITEM_VALUE:
						$this->field_column_values[$key] = $value['name'] === '' ? $value['item'] : $value['name'];

						if (array_key_exists('display', $value)
								&& $value['display'] == CWidgetFieldColumnsList::DISPLAY_SPARKLINE) {
							$values['columns'][$key]['sparkline'] = array_key_exists('sparkline', $value)
								? array_replace(CWidgetFieldColumnsList::SPARKLINE_DEFAULT, $value['sparkline'])
								: CWidgetFieldColumnsList::SPARKLINE_DEFAULT;
						}
						break;

					case CWidgetFieldColumnsList::DATA_HOST_NAME:
						$this->field_column_values[$key] = $value['name'] === '' ? _('Host name') : $value['name'];
						break;

					case CWidgetFieldColumnsList::DATA_TEXT:
						$this->field_column_values[$key] = $value['name'] === '' ? $value['text'] : $value['name'];
						break;
				}
			}
		}

		return $values;
	}

	public function addFields(): self {
		return $this
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldMultiSelectGroup('groupids', _('Host groups'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldMultiSelectHost('hostids', _('Hosts'))
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldRadioButtonList('evaltype', _('Host tags'), [
					TAG_EVAL_TYPE_AND_OR => _('And/Or'),
					TAG_EVAL_TYPE_OR => _('Or')
				]))->setDefault(TAG_EVAL_TYPE_AND_OR)
			)
			->addField($this->isTemplateDashboard()
				? null
				: new CWidgetFieldTags('tags')
			)
			->addField(
				new CWidgetFieldCheckBox('maintenance',
					$this->isTemplateDashboard() ? _('Show data in maintenance') : _('Show hosts in maintenance')
				)
			)
			->addField(
				(new CWidgetFieldColumnsList('columns', _('Columns')))
					->setFlags(CWidgetField::FLAG_NOT_EMPTY | CWidgetField::FLAG_LABEL_ASTERISK)
			)
			->addField(
				(new CWidgetFieldSelect('column', _('Order by'), $this->field_column_values))
					->setDefault($this->field_column_values
						? self::DEFAULT_ORDER_COLUMN
						: CWidgetFieldSelect::DEFAULT_VALUE
					)
					->setFlags(CWidgetField::FLAG_LABEL_ASTERISK)
			)
			->addField(
				(new CWidgetFieldRadioButtonList('order', _('Order'), [
					Widget::ORDER_TOP_N => _('Top N'),
					Widget::ORDER_BOTTOM_N => _('Bottom N')
				]))->setDefault(Widget::ORDER_TOP_N)
			)
			->addField($this->isTemplateDashboard()
				? null
				: (new CWidgetFieldIntegerBox('show_lines', _('Host limit'), ZBX_MIN_WIDGET_LINES,
					ZBX_MAX_WIDGET_LINES
				))
					->setDefault(10)
					->setFlags(CWidgetField::FLAG_LABEL_ASTERISK)
			)
			->addField(
				new CWidgetFieldMultiSelectOverrideHost()
			)
			// Monzphere options.
			->addField(
				(new CWidgetFieldCheckBox('show_filter', _('Show filter box')))->setDefault(1)
			)
			->addField(
				(new CWidgetFieldRadioButtonList('value_click', _('Value click'), [
					Widget::VALUE_CLICK_OPEN => _('Open graph / values'),
					Widget::VALUE_CLICK_MENU => _('Item menu')
				]))->setDefault(Widget::VALUE_CLICK_OPEN)
			)
			->addField(
				(new CWidgetFieldCheckBox('hover_graph', _('Graph preview on hover')))->setDefault(1)
			)
			->addField(
				(new CWidgetFieldSelect('hover_period', _('Preview period'), [
					3600 => _('1 hour'),
					86400 => _('24 hours'),
					604800 => _('7 days')
				]))->setDefault(Widget::DEFAULT_HOVER_PERIOD)
			)
			->addField(
				(new CWidgetFieldCheckBox('url_links', _('Show URLs in text columns as links')))->setDefault(1)
			)
			->addField(
				(new CWidgetFieldCheckBox('column_toggle', _('Show "Columns" menu')))->setDefault(1)
			)
			->addField(
				(new CWidgetFieldTextBox('hidden_columns', _('Columns hidden by default')))->setMaxLength(2048)
			);
	}
}
