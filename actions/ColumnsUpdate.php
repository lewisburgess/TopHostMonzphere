<?php declare(strict_types = 0);
/*
** Top hosts Monzphere - per-user column visibility.
**
** Saves which columns the current Zabbix user has hidden in one widget, in that user's profile (table "profiles"),
** so the choice follows the user to any browser or PC. Same storage pattern as the stock Host navigator widget:
**   idx  web.dashboard.widget.thm.columns.state   idx2 = widgetid   value = signature of the widget's default hidden columns
**   idx  web.dashboard.widget.thm.columns.<n>     idx2 = widgetid   value = one hidden column name (normalised), n = 0..
** reset=1 deletes the user's saved choice for the widget (back to the widget's defaults).
**/


namespace Modules\TopHostsMonzphere\Actions;

use CController,
	CControllerResponseData,
	CProfile;

class ColumnsUpdate extends CController {

	public const IDX_STATE = 'web.dashboard.widget.thm.columns.state';
	public const IDX_NAME = 'web.dashboard.widget.thm.columns.';
	private const MAX_COLUMNS = 100;

	protected function init(): void {
		$this->setPostContentType(self::POST_CONTENT_TYPE_JSON);
	}

	protected function checkInput(): bool {
		$fields = [
			'widgetid' =>	'required|db widget.widgetid',
			'state' =>		'string',
			'hidden' =>		'array',
			'reset' =>		'in 0,1'
		];

		$ret = $this->validateInput($fields);

		if ($ret) {
			foreach ($this->getInput('hidden', []) as $name) {
				if (!is_string($name) || mb_strlen($name) > 255) {
					$ret = false;
					break;
				}
			}

			if (count($this->getInput('hidden', [])) > self::MAX_COLUMNS || mb_strlen($this->getInput('state', '')) > 255) {
				$ret = false;
			}
		}

		if (!$ret) {
			$this->setResponse(new CControllerResponseData(['main_block' => json_encode([
				'error' => [
					'messages' => array_column(get_and_clear_messages(), 'message') ?: [_('Invalid parameters.')]
				]
			])]));
		}

		return $ret;
	}

	protected function checkPermissions(): bool {
		return $this->getUserType() >= USER_TYPE_ZABBIX_USER;
	}

	/**
	 * The current user's saved choice for a widget: ['state' => string, 'hidden' => string[]] or null if none.
	 */
	public static function load(string $widgetid): ?array {
		$state = CProfile::get(self::IDX_STATE, null, $widgetid);

		if ($state === null) {
			return null;
		}

		$hidden = [];

		for ($n = 0; $n < self::MAX_COLUMNS; $n++) {
			$name = CProfile::get(self::IDX_NAME.$n, null, $widgetid);

			if ($name === null) {
				break;
			}

			$hidden[] = $name;
		}

		return ['state' => $state, 'hidden' => $hidden];
	}

	protected function doAction(): void {
		$widgetid = $this->getInput('widgetid');
		$hidden = array_values(array_unique(array_filter(array_map(
			static fn($name) => mb_strtolower(trim($name)), $this->getInput('hidden', [])
		), 'strlen')));

		DBstart();

		// Remove the previous list first (it may have been longer).
		$old = [];

		for ($n = 0; $n < self::MAX_COLUMNS; $n++) {
			if (CProfile::get(self::IDX_NAME.$n, null, $widgetid) === null) {
				break;
			}

			$old[] = $n;
		}

		foreach ($old as $n) {
			CProfile::delete(self::IDX_NAME.$n, $widgetid);
		}

		if ($this->getInput('reset', 0) == 1) {
			CProfile::delete(self::IDX_STATE, $widgetid);
		}
		else {
			CProfile::update(self::IDX_STATE, $this->getInput('state', ''), PROFILE_TYPE_STR, $widgetid);

			foreach ($hidden as $n => $name) {
				CProfile::update(self::IDX_NAME.$n, $name, PROFILE_TYPE_STR, $widgetid);
			}
		}

		DBend();

		$this->setResponse(new CControllerResponseData(['main_block' => json_encode([])]));
	}
}
