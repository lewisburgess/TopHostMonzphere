<?php declare(strict_types = 0);
/*
** Top hosts Monzphere - hover graph preview data.
**
** Returns, for one item the current user can read, the data needed by the hover popup:
** item / host name, last value, min / avg / max over the period and a graph series (bucketed to the popup width).
** Read-only: everything goes through the Item API (permission checks) and the history manager, the same
** sources the stock widget uses for sparklines.
**
** This program is free software: you can redistribute it and/or modify it under the terms of
** the GNU Affero General Public License as published by the Free Software Foundation, version 3.
**/


namespace Modules\TopHostsMonzphere\Actions;

use API,
	CController,
	CControllerResponseData,
	CItemHelper,
	CSettingsHelper,
	CSvgGraph,
	CUrl,
	Manager;

class ItemPreview extends CController {

	// Allowed preview periods, seconds.
	public const PERIODS = [3600, 86400, 604800];

	private const MAX_WIDTH = 1000;

	protected function init(): void {
		$this->disableCsrfValidation();
	}

	protected function checkPermissions(): bool {
		return $this->getUserType() >= USER_TYPE_ZABBIX_USER;
	}

	protected function checkInput(): bool {
		$ret = $this->validateInput([
			'itemid' =>	'required|db items.itemid',
			'period' =>	'in '.implode(',', self::PERIODS),
			'width' =>	'int32|ge 50|le '.self::MAX_WIDTH
		]);

		if (!$ret) {
			$this->respond(['error' => ['messages' => array_column(get_and_clear_messages(), 'message')]]);
		}

		return $ret;
	}

	protected function doAction(): void {
		$db_items = API::Item()->get([
			'output' => ['itemid', 'hostid', 'name_resolved', 'value_type', 'units', 'history', 'trends'],
			'selectHosts' => ['name'],
			'selectValueMap' => ['mappings'],
			'itemids' => $this->getInput('itemid'),
			'webitems' => true
		]);

		if (!$db_items) {
			$this->respond(['error' => ['messages' => [_('No permissions to referred object or it does not exist!')]]]);

			return;
		}

		$item = $db_items[0];
		$item['valuemap'] = $item['valuemap'] ?? [];
		$period = (int) $this->getInput('period', 86400);
		$width = (int) $this->getInput('width', 340);
		$time_to = time();
		$time_from = $time_to - $period;
		$is_numeric = in_array($item['value_type'], [ITEM_VALUE_TYPE_FLOAT, ITEM_VALUE_TYPE_UINT64]);

		$result = [
			'itemid' => $item['itemid'],
			'name' => $item['name_resolved'],
			'host' => $item['hosts'][0]['name'] ?? '',
			'numeric' => $is_numeric,
			'period' => $period,
			'last' => '',
			'last_clock' => null,
			'min' => '',
			'avg' => '',
			'max' => '',
			'points' => [],
			'graph_url' => self::historyUrl('showgraph', $item['itemid'], $period),
			'values_url' => self::historyUrl('showvalues', $item['itemid'], $period)
		];

		$last = Manager::History()->getLastValues([$item], 1,
			timeUnitToSeconds(CSettingsHelper::get(CSettingsHelper::HISTORY_PERIOD))
		);

		if (array_key_exists($item['itemid'], $last) && $last[$item['itemid']]) {
			$result['last'] = formatHistoryValue($last[$item['itemid']][0]['value'], $item, true);
			$result['last_clock'] = (int) $last[$item['itemid']][0]['clock'];
		}

		if ($is_numeric) {
			$items = CItemHelper::addDataSource([$item], $time_from);
			$rows = Manager::History()->getGraphAggregationByWidth($items, $time_from, $time_to, $width);

			if (array_key_exists($item['itemid'], $rows) && $rows[$item['itemid']]['data']) {
				$data = $rows[$item['itemid']]['data'];
				$min = null;
				$max = null;
				$sum = 0;
				$count = 0;
				$points = [];

				foreach ($data as $row) {
					$min = $min === null ? (float) $row['min'] : min($min, (float) $row['min']);
					$max = $max === null ? (float) $row['max'] : max($max, (float) $row['max']);
					$sum += (float) $row['avg'] * (int) $row['count'];
					$count += (int) $row['count'];
					$points[$row['clock']] = $row['avg'];
				}

				ksort($points);
				$points += CSvgGraph::getMissingData($points, SVG_GRAPH_MISSING_DATA_NONE);
				ksort($points);

				foreach ($points as $ts => $value) {
					$result['points'][] = [(int) $ts, $value === null ? null : (float) $value];
				}

				$format = static fn($value) => formatHistoryValue($value, ['valuemap' => []] + $item, true);

				$result['min'] = $format($min);
				$result['max'] = $format($max);
				$result['avg'] = $count > 0 ? $format($sum / $count) : '';
				$result['source'] = $rows[$item['itemid']]['source'];
			}
		}

		$this->respond($result);
	}

	private static function historyUrl(string $action, string $itemid, int $period): string {
		return (new CUrl('history.php'))
			->setArgument('action', $action)
			->setArgument('itemids', [$itemid])
			->setArgument('from', 'now-'.$period.'s')
			->setArgument('to', 'now')
			->getUrl();
	}

	private function respond(array $data): void {
		$this->setResponse(
			(new CControllerResponseData(['main_block' => json_encode($data, JSON_THROW_ON_ERROR)]))->disableView()
		);
	}
}
