class GameBoyAdvanceKeypad {
	constructor() {
		this.KEYCODE_LEFT = 37;
		this.KEYCODE_UP = 38;
		this.KEYCODE_RIGHT = 39;
		this.KEYCODE_DOWN = 40;
		this.KEYCODE_START = 13;
		this.KEYCODE_SELECT = 220;
		this.KEYCODE_A = 90;
		this.KEYCODE_B = 88;
		this.KEYCODE_L = 65;
		this.KEYCODE_R = 83;

		this.GAMEPAD_LEFT = 14;
		this.GAMEPAD_UP = 12;
		this.GAMEPAD_RIGHT = 15;
		this.GAMEPAD_DOWN = 13;
		this.GAMEPAD_START = 9;
		this.GAMEPAD_SELECT = 8;
		this.GAMEPAD_A = 1;
		this.GAMEPAD_B = 0;
		this.GAMEPAD_L = 4;
		this.GAMEPAD_R = 5;
		this.GAMEPAD_THRESHOLD = 0.2;
		this.GAMEPAD_AXIS_X = 0;
		this.GAMEPAD_AXIS_Y = 1;
		this.GAMEPAD_AXIS_THRESHOLD = 0.25;
		// Leave room for non-standard pads while bounding per-frame capture work.
		this.GAMEPAD_MAX_MAPPABLE_AXES = 16;

		this.A = 0;
		this.B = 1;
		this.SELECT = 2;
		this.START = 3;
		this.RIGHT = 4;
		this.LEFT = 5;
		this.UP = 6;
		this.DOWN = 7;
		this.R = 8;
		this.L = 9;

		this.currentDown = 0x03ff;
		this.keyboardDown = 0x03ff;
		this.gamepadDown = 0x03ff;
		this.eatInput = false;

		this.gamepads = [];
		this.gamepadProfiles = Object.create(null);
		this.gamepadAxisThresholds = Object.create(null);
		this.selectedGamepadProfileId = "";
		this.onGamepadChange = null;
		this.lastGamepadSignature = null;
		this.gamepadMappings = this.getDefaultGamepadMappings();
		this.gamepadManualMapping = false;
		this.gamepadManualMappings = {};
		this.onInputChange = null;
		this.mappingStorageKey = "gbajs2.inputMappings";
		this.onMappingChange = null;
		this.remappingKeyId = "";
		this.remappingGamepadId = "";
		this.remappingGamepadProfileId = "";
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.gamepadCaptureRelease = null;
		this.loadInputMappings();
	}
	getKeyIds() {
		return [
			"A",
			"B",
			"SELECT",
			"START",
			"RIGHT",
			"LEFT",
			"UP",
			"DOWN",
			"R",
			"L"
		];
	}
	getKeycode(keyId) {
		switch (keyId) {
			case "A":
				return this.KEYCODE_A;
			case "B":
				return this.KEYCODE_B;
			case "SELECT":
				return this.KEYCODE_SELECT;
			case "START":
				return this.KEYCODE_START;
			case "RIGHT":
				return this.KEYCODE_RIGHT;
			case "LEFT":
				return this.KEYCODE_LEFT;
			case "UP":
				return this.KEYCODE_UP;
			case "DOWN":
				return this.KEYCODE_DOWN;
			case "R":
				return this.KEYCODE_R;
			case "L":
				return this.KEYCODE_L;
		}
		return null;
	}
	setKeycode(keyId, keycode) {
		switch (keyId) {
			case "A":
				this.KEYCODE_A = keycode;
				break;
			case "B":
				this.KEYCODE_B = keycode;
				break;
			case "SELECT":
				this.KEYCODE_SELECT = keycode;
				break;
			case "START":
				this.KEYCODE_START = keycode;
				break;
			case "RIGHT":
				this.KEYCODE_RIGHT = keycode;
				break;
			case "LEFT":
				this.KEYCODE_LEFT = keycode;
				break;
			case "UP":
				this.KEYCODE_UP = keycode;
				break;
			case "DOWN":
				this.KEYCODE_DOWN = keycode;
				break;
			case "R":
				this.KEYCODE_R = keycode;
				break;
			case "L":
				this.KEYCODE_L = keycode;
				break;
		}
	}
	getDefaultGamepadMappings() {
		return {
			A: { type: "button", index: this.GAMEPAD_A },
			B: { type: "button", index: this.GAMEPAD_B },
			SELECT: { type: "button", index: this.GAMEPAD_SELECT },
			START: { type: "button", index: this.GAMEPAD_START },
			RIGHT: {
				type: "button",
				index: this.GAMEPAD_RIGHT,
				alternate: {
					type: "axis",
					index: this.GAMEPAD_AXIS_X,
					direction: 1
				}
			},
			LEFT: {
				type: "button",
				index: this.GAMEPAD_LEFT,
				alternate: {
					type: "axis",
					index: this.GAMEPAD_AXIS_X,
					direction: -1
				}
			},
			UP: {
				type: "button",
				index: this.GAMEPAD_UP,
				alternate: {
					type: "axis",
					index: this.GAMEPAD_AXIS_Y,
					direction: -1
				}
			},
			DOWN: {
				type: "button",
				index: this.GAMEPAD_DOWN,
				alternate: {
					type: "axis",
					index: this.GAMEPAD_AXIS_Y,
					direction: 1
				}
			},
			R: { type: "button", index: this.GAMEPAD_R },
			L: { type: "button", index: this.GAMEPAD_L }
		};
	}
	isValidKeyId(keyId) {
		return this.getKeyIds().indexOf(keyId) !== -1;
	}
	isValidKeycode(keycode) {
		return (
			typeof keycode === "number" &&
			isFinite(keycode) &&
			Math.floor(keycode) === keycode &&
			keycode > 0 &&
			keycode <= 65535
		);
	}
	isValidGamepadMapping(mapping, depth) {
		depth = depth || 0;
		if (depth > 1) {
			return false;
		}
		if (!mapping || typeof mapping !== "object") {
			return false;
		}
		var validBase = false;
		if (mapping.type === "button") {
			validBase = (
				typeof mapping.index === "number" &&
				isFinite(mapping.index) &&
				Math.floor(mapping.index) === mapping.index &&
				mapping.index >= 0 &&
				mapping.index < 64
			);
		} else if (mapping.type === "axis") {
			validBase = (
				typeof mapping.index === "number" &&
				isFinite(mapping.index) &&
				Math.floor(mapping.index) === mapping.index &&
				mapping.index >= 0 &&
				mapping.index < this.GAMEPAD_MAX_MAPPABLE_AXES &&
				(mapping.direction === -1 || mapping.direction === 1)
			);
		}
		return (
			validBase &&
			(mapping.alternate === undefined ||
				this.isValidGamepadMapping(mapping.alternate, depth + 1))
		);
	}
	cloneGamepadMapping(mapping) {
		var clone = {
			type: mapping.type,
			index: mapping.index,
			direction: mapping.direction
		};
		if (mapping.alternate) {
			clone.alternate = this.cloneGamepadMapping(mapping.alternate);
		}
		return clone;
	}
	getGamepadProfileId(gamepad) {
		if (!gamepad) {
			return "";
		}
		if (typeof gamepad.id === "string" && gamepad.id.trim()) {
			return "id:" + gamepad.id.trim().slice(0, 256);
		}
		return Number.isInteger(gamepad.index) && gamepad.index >= 0
			? "index:" + gamepad.index
			: "";
	}
	getGamepadByProfileId(profileId) {
		if (!profileId) {
			return null;
		}
		for (var i = 0; i < this.gamepads.length; ++i) {
			var gamepad = this.gamepads[i];
			if (
				gamepad &&
				gamepad.connected !== false &&
				this.getGamepadProfileId(gamepad) === profileId
			) {
				return gamepad;
			}
		}
		return null;
	}
	getGamepadMappingForProfile(profileId, keyId) {
		var profile = profileId && this.gamepadProfiles[profileId];
		return profile && Object.prototype.hasOwnProperty.call(profile, keyId)
			? profile[keyId]
			: this.gamepadMappings[keyId];
	}
	getGamepadAxisThresholdForProfile(profileId) {
		var threshold = profileId && this.gamepadAxisThresholds[profileId];
		return typeof threshold === "number" && isFinite(threshold) &&
			threshold >= 0.1 && threshold <= 0.5
			? threshold
			: this.GAMEPAD_AXIS_THRESHOLD;
	}
	decodeGamepadProfile(input) {
		var profile = input;
		if (typeof input === "string") {
			if (input.length > 16 * 1024) {
				throw new RangeError("手柄配置文件超过 16 KiB");
			}
			try {
				profile = JSON.parse(input);
			} catch (error) {
				throw new TypeError("手柄配置文件不是有效的 JSON");
			}
		}
		if (
			!profile ||
			typeof profile !== "object" ||
			Array.isArray(profile) ||
			profile.format !== "gbajs2-gamepad-profile" ||
			profile.version !== 1 ||
			(profile.sourceLayout !== "standard" && profile.sourceLayout !== "custom") ||
			!profile.mappings ||
			typeof profile.mappings !== "object" ||
			Array.isArray(profile.mappings) ||
			typeof profile.axisThreshold !== "number" ||
			!isFinite(profile.axisThreshold) ||
			profile.axisThreshold < 0.1 ||
			profile.axisThreshold > 0.5
		) {
			throw new TypeError("不支持或损坏的手柄配置文件");
		}
		var allowedFields = ["format", "version", "sourceLayout", "mappings", "axisThreshold"];
		if (Object.keys(profile).some(function (key) {
			return allowedFields.indexOf(key) === -1;
		})) {
			throw new TypeError("手柄配置文件包含未知字段");
		}
		var keyIds = this.getKeyIds();
		var mappingIds = Object.keys(profile.mappings);
		if (!mappingIds.length || mappingIds.length > keyIds.length) {
			throw new TypeError("手柄配置文件没有可用按键映射");
		}
		var mappings = Object.create(null);
		for (var i = 0; i < mappingIds.length; ++i) {
			var keyId = mappingIds[i];
			var mapping = profile.mappings[keyId];
			if (keyIds.indexOf(keyId) === -1 || !this.isValidGamepadMapping(mapping)) {
				throw new TypeError("手柄配置文件包含无效的按键映射");
			}
			mappings[keyId] = this.cloneGamepadMapping(mapping);
		}
		return {
			format: "gbajs2-gamepad-profile",
			version: 1,
			sourceLayout: profile.sourceLayout,
			mappings: mappings,
			axisThreshold: profile.axisThreshold
		};
	}
	exportGamepadProfile(profileId) {
		profileId = profileId || this.selectedGamepadProfileId;
		var gamepad = this.getGamepadByProfileId(profileId);
		if (!gamepad) {
			throw new Error("请先连接并选择要导出的手柄");
		}
		var sourceLayout = gamepad.mapping === "standard" ? "standard" : "custom";
		var mappings = Object.create(null);
		var keyIds = this.getKeyIds();
		var profile = this.gamepadProfiles[profileId];
		for (var i = 0; i < keyIds.length; ++i) {
			var keyId = keyIds[i];
			if (sourceLayout === "custom") {
				if (profile && Object.prototype.hasOwnProperty.call(profile, keyId)) {
					mappings[keyId] = this.cloneGamepadMapping(profile[keyId]);
				}
			} else {
				mappings[keyId] = this.cloneGamepadMapping(
					this.getGamepadMappingForProfile(profileId, keyId)
				);
			}
		}
		if (!Object.keys(mappings).length) {
			throw new Error("请先为所选的非标准手柄设置至少一个按键");
		}
		return JSON.stringify({
			format: "gbajs2-gamepad-profile",
			version: 1,
			sourceLayout: sourceLayout,
			mappings: mappings,
			axisThreshold: this.getGamepadAxisThresholdForProfile(profileId)
		});
	}
	applyGamepadProfile(input, profileId) {
		var profile = this.decodeGamepadProfile(input);
		profileId = profileId || this.selectedGamepadProfileId;
		if (!this.getGamepadByProfileId(profileId)) {
			return false;
		}
		this.gamepadProfiles[profileId] = profile.mappings;
		if (/^id:[^\r\n]{1,256}$/.test(profileId)) {
			this.gamepadAxisThresholds[profileId] = profile.axisThreshold;
		} else {
			// Index-only identities are temporary, so keep their imported dead
			// zone as the legacy default that can be saved across sessions.
			this.GAMEPAD_AXIS_THRESHOLD = profile.axisThreshold;
		}
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
	hasGamepadProfileMapping(profileId, keyId) {
		var profile = profileId && this.gamepadProfiles[profileId];
		return !!(
			profile &&
			Object.prototype.hasOwnProperty.call(profile, keyId)
		);
	}
	selectGamepadProfile(profileId) {
		if (typeof profileId !== "string") {
			return false;
		}
		if (
			profileId &&
			!this.gamepads.some((gamepad) =>
				gamepad &&
				gamepad.connected !== false &&
				this.getGamepadProfileId(gamepad) === profileId
			)
		) {
			return false;
		}
		if (this.selectedGamepadProfileId !== profileId) {
			this.selectedGamepadProfileId = profileId;
			this.notifyMappingChange();
		}
		return true;
	}
	syncSelectedGamepadProfile() {
		if (this.getGamepadByProfileId(this.selectedGamepadProfileId)) {
			return;
		}
		this.selectedGamepadProfileId = "";
		for (var i = 0; i < this.gamepads.length; ++i) {
			var gamepad = this.gamepads[i];
			if (gamepad && gamepad.connected !== false) {
				this.selectedGamepadProfileId = this.getGamepadProfileId(gamepad);
				if (this.selectedGamepadProfileId) {
					return;
				}
			}
		}
	}
	loadInputMappings() {
		try {
			if (typeof window === "undefined" || !window.localStorage) {
				return;
			}
			var serialized = window.localStorage.getItem(this.mappingStorageKey);
			if (!serialized) {
				return;
			}
			var stored = JSON.parse(serialized);
			if (!stored || typeof stored !== "object") {
				return;
			}
			if (
				typeof stored.gamepadAxisThreshold === "number" &&
				isFinite(stored.gamepadAxisThreshold) &&
				stored.gamepadAxisThreshold >= 0.1 &&
				stored.gamepadAxisThreshold <= 0.5
			) {
				this.GAMEPAD_AXIS_THRESHOLD = stored.gamepadAxisThreshold;
			}
			var storedAxisThresholds = stored.gamepadAxisThresholds;
			if (
				storedAxisThresholds &&
				typeof storedAxisThresholds === "object" &&
				!Array.isArray(storedAxisThresholds)
			) {
				var thresholdProfileIds = Object.keys(storedAxisThresholds)
					.filter(function (profileId) {
						return /^id:[^\r\n]{1,256}$/.test(profileId);
					})
					.slice(0, 16);
				for (var thresholdIndex = 0; thresholdIndex < thresholdProfileIds.length; ++thresholdIndex) {
					var thresholdProfileId = thresholdProfileIds[thresholdIndex];
					var thresholdValue = storedAxisThresholds[thresholdProfileId];
					if (
						typeof thresholdValue === "number" &&
						isFinite(thresholdValue) &&
						thresholdValue >= 0.1 &&
						thresholdValue <= 0.5
					) {
						this.gamepadAxisThresholds[thresholdProfileId] = thresholdValue;
					}
				}
			}
			var ids = this.getKeyIds();
			var hasManualGamepadMappings =
				stored.gamepadManualMappings &&
				typeof stored.gamepadManualMappings === "object" &&
				!Array.isArray(stored.gamepadManualMappings);
			var storedProfiles = stored.gamepadProfiles;
			if (
				storedProfiles &&
				typeof storedProfiles === "object" &&
				!Array.isArray(storedProfiles)
			) {
				var profileIds = Object.keys(storedProfiles)
					.filter(function (profileId) {
						return /^id:[^\r\n]{1,256}$/.test(profileId);
					})
					.slice(0, 16);
				for (
					var profileIndex = 0;
					profileIndex < profileIds.length;
					++profileIndex
				) {
					var profileId = profileIds[profileIndex];
					var storedProfile = storedProfiles[profileId];
					if (
						!storedProfile ||
						typeof storedProfile !== "object" ||
						Array.isArray(storedProfile)
					) {
						continue;
					}
					var profile = Object.create(null);
					for (
						var profileKeyIndex = 0;
						profileKeyIndex < ids.length;
						++profileKeyIndex
					) {
						var profileKeyId = ids[profileKeyIndex];
						if (this.isValidGamepadMapping(storedProfile[profileKeyId])) {
							profile[profileKeyId] = this.cloneGamepadMapping(
								storedProfile[profileKeyId]
							);
						}
					}
					if (Object.keys(profile).length) {
						this.gamepadProfiles[profileId] = profile;
					}
				}
			}
			if (hasManualGamepadMappings) {
				for (var manualIndex = 0; manualIndex < ids.length; ++manualIndex) {
					if (stored.gamepadManualMappings[ids[manualIndex]] === true) {
						this.gamepadManualMappings[ids[manualIndex]] = true;
					}
				}
			}
			var defaultGamepadMappings = this.getDefaultGamepadMappings();
			for (var i = 0; i < ids.length; ++i) {
				var keyId = ids[i];
				if (
					stored.keyboard &&
					this.isValidKeycode(stored.keyboard[keyId])
				) {
					this.setKeycode(keyId, stored.keyboard[keyId]);
				}
				if (
					stored.gamepad &&
					this.isValidGamepadMapping(stored.gamepad[keyId])
				) {
					var mapping = this.cloneGamepadMapping(
						stored.gamepad[keyId]
					);
					this.gamepadMappings[keyId] = mapping;
					// Older records predate per-button custom-layout enablement.
					// A changed binding is explicit, but defaults remain disabled for
					// nonstandard layouts until the user maps each control.
					if (
						!hasManualGamepadMappings &&
						JSON.stringify(mapping) !==
						JSON.stringify(defaultGamepadMappings[keyId])
					) {
						this.gamepadManualMappings[keyId] = true;
					}
				}
			}
			this.gamepadManualMapping = ids.some((keyId) =>
				this.gamepadManualMappings[keyId] === true
			);
		} catch (error) {
			// Storage can be disabled by the browser; default mappings still work.
		}
	}
	saveInputMappings() {
		try {
			if (typeof window === "undefined" || !window.localStorage) {
				return;
			}
			var keyboard = {};
			var ids = this.getKeyIds();
			var gamepadProfiles = {};
			var gamepadAxisThresholds = {};
			var thresholdProfileIds = Object.keys(this.gamepadAxisThresholds)
				.filter(function (profileId) {
					return /^id:[^\r\n]{1,256}$/.test(profileId);
				})
				.slice(0, 16);
			for (var thresholdIndex = 0; thresholdIndex < thresholdProfileIds.length; ++thresholdIndex) {
				var thresholdProfileId = thresholdProfileIds[thresholdIndex];
				var thresholdValue = this.gamepadAxisThresholds[thresholdProfileId];
				if (
					typeof thresholdValue === "number" &&
					isFinite(thresholdValue) &&
					thresholdValue >= 0.1 &&
					thresholdValue <= 0.5
				) {
					gamepadAxisThresholds[thresholdProfileId] = thresholdValue;
				}
			}
			var profileIds = Object.keys(this.gamepadProfiles)
				.filter(function (profileId) {
					return /^id:[^\r\n]{1,256}$/.test(profileId);
				})
				.slice(0, 16);
			for (
				var profileIndex = 0;
				profileIndex < profileIds.length;
				++profileIndex
			) {
				var profileId = profileIds[profileIndex];
				var profile = this.gamepadProfiles[profileId];
				var savedProfile = {};
				for (
					var profileKeyIndex = 0;
					profileKeyIndex < ids.length;
					++profileKeyIndex
				) {
					var profileKeyId = ids[profileKeyIndex];
					if (this.isValidGamepadMapping(profile[profileKeyId])) {
						savedProfile[profileKeyId] = this.cloneGamepadMapping(
							profile[profileKeyId]
						);
					}
				}
				if (Object.keys(savedProfile).length) {
					gamepadProfiles[profileId] = savedProfile;
				}
			}
			for (var i = 0; i < ids.length; ++i) {
				keyboard[ids[i]] = this.getKeycode(ids[i]);
			}
			window.localStorage.setItem(
				this.mappingStorageKey,
				JSON.stringify({
					keyboard: keyboard,
					gamepad: this.gamepadMappings,
					gamepadProfiles: gamepadProfiles,
					gamepadAxisThresholds: gamepadAxisThresholds,
					gamepadAxisThreshold: this.GAMEPAD_AXIS_THRESHOLD,
					gamepadManualMapping: this.gamepadManualMapping,
					gamepadManualMappings: this.gamepadManualMappings
				})
			);
		} catch (error) {
			// Mapping changes remain active for this session if storage is unavailable.
		}
	}
	setGamepadAxisThreshold(value) {
		value = typeof value === "number" ? value : Number(value);
		if (!isFinite(value)) {
			return false;
		}
		value = Math.round(Math.max(0.1, Math.min(0.5, value)) * 100) / 100;
		var profileId = this.selectedGamepadProfileId;
		var hasSelectedGamepad = !!this.getGamepadByProfileId(profileId);
		var hasStableProfileId = /^id:[^\r\n]{1,256}$/.test(profileId);
		var currentValue = this.getGamepadAxisThresholdForProfile(
			hasSelectedGamepad && hasStableProfileId ? profileId : ""
		);
		if (value === currentValue) {
			return true;
		}
		if (hasSelectedGamepad && hasStableProfileId) {
			this.gamepadAxisThresholds[profileId] = value;
		} else {
			this.GAMEPAD_AXIS_THRESHOLD = value;
		}
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
	resetGamepadProfile(profileId) {
		profileId = profileId || this.selectedGamepadProfileId;
		if (!this.getGamepadByProfileId(profileId)) {
			return false;
		}
		delete this.gamepadProfiles[profileId];
		delete this.gamepadAxisThresholds[profileId];
		this.updateGamepadState();
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
	notifyMappingChange() {
		if (typeof this.onMappingChange === "function") {
			this.onMappingChange();
		}
	}
	resetInputMappings() {
		this.KEYCODE_LEFT = 37;
		this.KEYCODE_UP = 38;
		this.KEYCODE_RIGHT = 39;
		this.KEYCODE_DOWN = 40;
		this.KEYCODE_START = 13;
		this.KEYCODE_SELECT = 220;
		this.KEYCODE_A = 90;
		this.KEYCODE_B = 88;
		this.KEYCODE_L = 65;
		this.KEYCODE_R = 83;
		this.GAMEPAD_AXIS_THRESHOLD = 0.25;
		this.gamepadMappings = this.getDefaultGamepadMappings();
		this.gamepadProfiles = Object.create(null);
		this.gamepadAxisThresholds = Object.create(null);
		this.gamepadManualMapping = false;
		this.gamepadManualMappings = {};
		this.remappingKeyId = "";
		this.remappingGamepadId = "";
		this.remappingGamepadProfileId = "";
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.releaseKeyboardInputs();
		this.saveInputMappings();
		this.notifyMappingChange();
	}
	releaseKeyboardInputs() {
		if (this.keyboardDown === 0x03ff) {
			return;
		}
		var previousDown = this.currentDown;
		this.keyboardDown = 0x03ff;
		this.updateCurrentDown(previousDown);
	}
	cancelRemapping() {
		this.remappingKeyId = "";
		this.remappingGamepadId = "";
		this.remappingGamepadProfileId = "";
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.notifyMappingChange();
	}
	keyboardHandler(e) {
		if (typeof document !== "undefined" && document.hidden) {
			this.keyboardBlurHandler();
			return;
		}
		if (
			e.type === "keydown" &&
			!e.repeat &&
			(e.keyCode || e.which) === 27 &&
			(this.remappingKeyId || this.remappingGamepadId)
		) {
			this.cancelRemapping();
			e.preventDefault();
			return;
		}
		if (this.remappingKeyId) {
			if (e.type === "keydown" && !e.repeat) {
				var keycode = e.keyCode || e.which;
				if (this.remapKeycode(this.remappingKeyId, keycode)) {
					e.preventDefault();
				}
			}
			return; // Could do an else and wrap the rest of the function in it, but this is cleaner
		}
		var toggle = 0;
		var keycode = e.keyCode || e.which;

		switch (keycode) {
			case this.KEYCODE_START:
				toggle = this.START;
				break;
			case this.KEYCODE_SELECT:
				toggle = this.SELECT;
				break;
			case this.KEYCODE_A:
				toggle = this.A;
				break;
			case this.KEYCODE_B:
				toggle = this.B;
				break;
			case this.KEYCODE_L:
				toggle = this.L;
				break;
			case this.KEYCODE_R:
				toggle = this.R;
				break;
			case this.KEYCODE_UP:
				toggle = this.UP;
				break;
			case this.KEYCODE_RIGHT:
				toggle = this.RIGHT;
				break;
			case this.KEYCODE_DOWN:
				toggle = this.DOWN;
				break;
			case this.KEYCODE_LEFT:
				toggle = this.LEFT;
				break;
			default:
				return;
		}

		toggle = 1 << toggle;
		if (this.isInteractiveTarget(e.target)) {
			// Let focused controls consume their own keys. Still accept a keyup
			// for a game key that was pressed before focus moved into a control,
			// otherwise that key can remain stuck down until the window blurs.
			if (e.type !== "keyup" || (this.keyboardDown & toggle) !== 0) {
				return;
			}
		}
		var previousDown = this.currentDown;
		if (e.type == "keydown") {
			this.keyboardDown &= ~toggle;
		} else {
			this.keyboardDown |= toggle;
		}
		this.updateCurrentDown(previousDown);

		if (this.eatInput && !this.isInteractiveTarget(e.target)) {
			e.preventDefault();
		}
	}
	isInteractiveTarget(target) {
		if (!target) {
			return false;
		}
		var tagName = String(target.tagName || "").toUpperCase();
		return (
			target.isContentEditable ||
			tagName === "BUTTON" ||
			tagName === "INPUT" ||
			tagName === "SELECT" ||
			tagName === "TEXTAREA" ||
			tagName === "A"
		);
	}
	keyboardBlurHandler() {
		if (this.keyboardDown == 0x03ff) {
			return;
		}
		var previousDown = this.currentDown;
		this.keyboardDown = 0x03ff;
		this.updateCurrentDown(previousDown);
	}
	visibilityChangeHandler() {
		if (typeof document === "undefined" || !document.hidden) {
			return;
		}
		this.keyboardDown = 0x03ff;
		this.gamepadCaptureStates = {};
		this.gamepadCaptureReady = false;
		this.setGamepadDown(0x03ff);
	}
	gamepadHandler(gamepad) {
		this.setGamepadDown(~this.getGamepadInput(gamepad) & 0x03ff);
	}
	getGamepadAxis(axisIndex) {
		if (
			typeof axisIndex !== "number" ||
			!Number.isInteger(axisIndex) ||
			axisIndex < 0 ||
			axisIndex > 3
		) {
			return null;
		}
		var strongestAxis = null;
		var strongestMagnitude = -1;
		for (var i = 0; i < this.gamepads.length; ++i) {
			var gamepad = this.gamepads[i];
			var mapping = gamepad && gamepad.mapping;
			if (
				!gamepad ||
				gamepad.connected === false ||
				(mapping !== undefined &&
					mapping !== null &&
					mapping !== "standard")
			) {
				continue;
			}
			var axes = gamepad.axes || [];
			var axis = axes[axisIndex];
			if (typeof axis === "number" && isFinite(axis)) {
				var magnitude = Math.abs(axis);
				if (magnitude > strongestMagnitude) {
					strongestAxis = axis;
					strongestMagnitude = magnitude;
				}
			}
		}
		return strongestAxis;
	}
	getGamepadInput(gamepad) {
		if (!gamepad || gamepad.connected === false) {
			return 0;
		}
		var value = 0;
		var profileId = this.getGamepadProfileId(gamepad);
		if (this.isGamepadBindingPressed(gamepad, "LEFT", profileId)) {
			value |= 1 << this.LEFT;
		}
		if (this.isGamepadBindingPressed(gamepad, "UP", profileId)) {
			value |= 1 << this.UP;
		}
		if (this.isGamepadBindingPressed(gamepad, "RIGHT", profileId)) {
			value |= 1 << this.RIGHT;
		}
		if (this.isGamepadBindingPressed(gamepad, "DOWN", profileId)) {
			value |= 1 << this.DOWN;
		}
		if (this.isGamepadBindingPressed(gamepad, "START", profileId)) {
			value |= 1 << this.START;
		}
		if (this.isGamepadBindingPressed(gamepad, "SELECT", profileId)) {
			value |= 1 << this.SELECT;
		}
		if (this.isGamepadBindingPressed(gamepad, "A", profileId)) {
			value |= 1 << this.A;
		}
		if (this.isGamepadBindingPressed(gamepad, "B", profileId)) {
			value |= 1 << this.B;
		}
		if (this.isGamepadBindingPressed(gamepad, "L", profileId)) {
			value |= 1 << this.L;
		}
		if (this.isGamepadBindingPressed(gamepad, "R", profileId)) {
			value |= 1 << this.R;
		}

		return value;
	}
	isGamepadBindingPressed(gamepad, keyId, profileId) {
		if (typeof profileId !== "string") {
			profileId = this.getGamepadProfileId(gamepad);
		}
		if (!this.isGamepadBindingEnabled(gamepad, keyId, profileId)) {
			return false;
		}
		return this.isGamepadMappingPressed(
			gamepad,
			this.getGamepadMappingForProfile(profileId, keyId),
			this.getGamepadAxisThresholdForProfile(profileId)
		);
	}
	isGamepadBindingEnabled(gamepad, keyId, profileId) {
		return (
			gamepad.mapping === undefined ||
			gamepad.mapping === null ||
			gamepad.mapping === "standard" ||
			this.gamepadManualMappings[keyId] === true ||
			this.hasGamepadProfileMapping(profileId, keyId)
		);
	}
	isGamepadMappingPressed(gamepad, mapping, axisThreshold) {
		if (!this.isValidGamepadMapping(mapping)) {
			return false;
		}
		if (typeof axisThreshold !== "number" || !isFinite(axisThreshold)) {
			axisThreshold = this.GAMEPAD_AXIS_THRESHOLD;
		}
		if (mapping.type === "button") {
			return !!(
				this.isButtonPressed((gamepad.buttons || [])[mapping.index]) ||
				(mapping.alternate &&
					this.isGamepadMappingPressed(gamepad, mapping.alternate, axisThreshold))
			);
		}
		return !!(
			this.isAxisPressed(
				(gamepad.axes || [])[mapping.index],
				mapping.direction,
				axisThreshold
			) ||
			(mapping.alternate &&
				this.isGamepadMappingPressed(gamepad, mapping.alternate, axisThreshold))
		);
	}
	isAxisPressed(axis, direction, threshold) {
		if (typeof axis !== "number" || !isFinite(axis)) {
			return false;
		}
		if (typeof threshold !== "number" || !isFinite(threshold)) {
			threshold = this.GAMEPAD_AXIS_THRESHOLD;
		}
		return direction < 0
			? axis < -threshold
			: axis > threshold;
	}
	isButtonPressed(button) {
		if (typeof button === "number") {
			return button > this.GAMEPAD_THRESHOLD;
		}
		return !!(
			button &&
			(typeof button.pressed === "boolean"
				? button.pressed
				: button.value > this.GAMEPAD_THRESHOLD)
		);
	}
	updateGamepadState() {
		var value = 0;
		var suppressedGamepadIndex = null;
		if (!this.remappingGamepadId) {
			if (this.gamepadCaptureRelease) {
				var capturedInputStillDown = false;
				for (var j = 0; j < this.gamepads.length; ++j) {
					var gamepad = this.gamepads[j];
					if (!gamepad) {
						continue;
					}
					var gamepadIndex =
						typeof gamepad.index === "number" ? gamepad.index : j;
					if (
						gamepadIndex === this.gamepadCaptureRelease.gamepadIndex &&
						this.isGamepadMappingPressed(
							gamepad,
							this.gamepadCaptureRelease.mapping,
							this.getGamepadAxisThresholdForProfile(
								this.getGamepadProfileId(gamepad)
							)
						)
					) {
						capturedInputStillDown = true;
						break;
					}
				}
				if (capturedInputStillDown) {
					suppressedGamepadIndex =
						this.gamepadCaptureRelease.gamepadIndex;
				} else {
					this.gamepadCaptureRelease = null;
				}
			}
			for (var i = 0; i < this.gamepads.length; ++i) {
				var gamepad = this.gamepads[i];
				if (!gamepad) {
					continue;
				}
				var gamepadIndex =
					typeof gamepad.index === "number" ? gamepad.index : i;
				if (gamepadIndex !== suppressedGamepadIndex) {
					value |= this.getGamepadInput(gamepad);
				}
			}
		}
		this.setGamepadDown(~value & 0x03ff);
	}
	getGamepadSnapshot(gamepad) {
		if (
			!gamepad ||
			gamepad.connected === false ||
			(gamepad.mapping &&
				gamepad.mapping !== "standard" &&
				!this.remappingGamepadId)
		) {
			return null;
		}
		var buttons = gamepad.buttons || [];
		var axes = gamepad.axes || [];
		var snapshot = { buttons: [], axes: [] };
		for (var i = 0; i < buttons.length; ++i) {
			snapshot.buttons[i] = this.isButtonPressed(buttons[i]);
		}
		for (
			var j = 0;
			j < axes.length && j < this.GAMEPAD_MAX_MAPPABLE_AXES;
			++j
		) {
			snapshot.axes[j] =
				typeof axes[j] === "number" && isFinite(axes[j]) ? axes[j] : 0;
		}
		return snapshot;
	}
	captureGamepadMapping() {
		if (!this.remappingGamepadId) {
			return false;
		}
		var nextStates = {};
		for (var i = 0; i < this.gamepads.length; ++i) {
			var gamepad = this.gamepads[i];
			var snapshot = this.getGamepadSnapshot(gamepad);
			if (!snapshot) {
				continue;
			}
				var stateId =
					typeof gamepad.index === "number" ? gamepad.index : i;
				var previous = this.gamepadCaptureStates[stateId];
				var axisThreshold = this.getGamepadAxisThresholdForProfile(
					this.getGamepadProfileId(gamepad)
				);
			if (this.gamepadCaptureReady) {
				for (
					var buttonIndex = 0;
					buttonIndex < snapshot.buttons.length && buttonIndex < 64;
					++buttonIndex
				) {
						if (
							snapshot.buttons[buttonIndex] &&
							(!previous || !previous.buttons[buttonIndex]) &&
							(!this.remappingGamepadProfileId ||
								this.getGamepadProfileId(gamepad) === this.remappingGamepadProfileId)
					) {
						var buttonMapping = {
							type: "button",
							index: buttonIndex
						};
						if (
							this.remapGamepadBinding(
							this.remappingGamepadId,
							buttonMapping,
							gamepad
							)
						) {
							this.gamepadCaptureRelease = {
								gamepadIndex: stateId,
								mapping: buttonMapping
							};
						}
						return true;
					}
				}
				for (
					var axisIndex = 0;
					axisIndex < snapshot.axes.length &&
					axisIndex < this.GAMEPAD_MAX_MAPPABLE_AXES;
					++axisIndex
				) {
					var axis = snapshot.axes[axisIndex];
					var direction =
						axis < -axisThreshold
							? -1
							: axis > axisThreshold
								? 1
								: 0;
					var previousAxis = previous ? previous.axes[axisIndex] || 0 : 0;
					var previousDirection =
						previousAxis < -axisThreshold
							? -1
							: previousAxis > axisThreshold
								? 1
								: 0;
					if (
						direction &&
						direction !== previousDirection &&
						(!this.remappingGamepadProfileId ||
							this.getGamepadProfileId(gamepad) === this.remappingGamepadProfileId)
					) {
						var axisMapping = {
							type: "axis",
							index: axisIndex,
							direction: direction
						};
						if (
							this.remapGamepadBinding(
							this.remappingGamepadId,
							axisMapping,
							gamepad
							)
						) {
							this.gamepadCaptureRelease = {
								gamepadIndex: stateId,
								mapping: axisMapping
							};
						}
						return true;
					}
				}
			}
			nextStates[stateId] = snapshot;
		}
		this.gamepadCaptureStates = nextStates;
		this.gamepadCaptureReady = true;
		return false;
	}
	notifyInputChange(previousDown) {
		if (this.core && this.core.irq) {
			this.core.irq.keypadInputChanged(previousDown, this.currentDown);
		}
		if (
			previousDown !== this.currentDown &&
			typeof this.onInputChange === "function"
		) {
			try {
				this.onInputChange(this.currentDown, previousDown);
			} catch (error) {
				// Input diagnostics must not be able to interrupt emulation.
			}
		}
	}
	gamepadConnectHandler(gamepad) {
		gamepad = gamepad && gamepad.gamepad ? gamepad.gamepad : gamepad;
		if (!gamepad) {
			return;
		}
		this.gamepads = this.gamepads.filter(function (other) {
			return (
				other &&
				other !== gamepad &&
				other.index !== gamepad.index
			);
		});
		this.gamepads.push(gamepad);
		this.syncSelectedGamepadProfile();
		this.notifyGamepadChange();
	}
	gamepadDisconnectHandler(gamepad) {
		gamepad = gamepad && gamepad.gamepad ? gamepad.gamepad : gamepad;
		if (!gamepad) {
			return;
		}
		this.gamepads = this.gamepads.filter(function (other) {
			return (
				other &&
				other !== gamepad &&
				(gamepad.index === undefined ||
					other.index !== gamepad.index)
			);
		});
		this.syncSelectedGamepadProfile();
		this.updateGamepadState();
		this.notifyGamepadChange();
	}
	getGamepadSignature(gamepads) {
		var entries = null;
		var connectedIndex = 0;
		gamepads = gamepads || [];
		for (var i = 0; i < gamepads.length; ++i) {
			var gamepad = gamepads[i];
			if (!gamepad || gamepad.connected === false) {
				continue;
			}
			if (!entries) {
				entries = [];
			}
			var gamepadIndex =
				typeof gamepad.index === "number"
					? gamepad.index
					: connectedIndex;
			entries.push(
				[gamepadIndex, gamepad.id || "", gamepad.mapping || ""].join(":")
			);
			++connectedIndex;
		}
		if (!entries) {
			return "";
		}
		entries.sort();
		return entries.join("|");
	}
	notifyGamepadChange() {
		var signature = this.getGamepadSignature(this.gamepads);
		if (signature === this.lastGamepadSignature) {
			return;
		}
		this.lastGamepadSignature = signature;
		if (typeof this.onGamepadChange === "function") {
			var count = this.gamepads.filter(function (gamepad) {
				return gamepad && gamepad.connected !== false;
			}).length;
			this.onGamepadChange(count);
		}
	}
	pollGamepads() {
		if (typeof document !== "undefined" && document.hidden) {
			this.gamepadCaptureStates = {};
			this.gamepadCaptureReady = false;
			this.setGamepadDown(0x03ff);
			return false;
		}
		var navigatorList = [];
		var hasGamepadApi = false;
		var pollFailed = false;
		if (typeof navigator !== "undefined") {
			try {
				var getGamepads =
					typeof navigator.getGamepads == "function"
						? navigator.getGamepads
						: navigator.webkitGetGamepads;
				if (typeof getGamepads == "function") {
					hasGamepadApi = true;
					navigatorList = getGamepads.call(navigator) || [];
				}
			} catch (error) {
				// A browser may deny polling until the user interacts with a pad.
				pollFailed = true;
			}
		}

		// Let's all give a shout out to Chrome for making us get the gamepads EVERY FRAME
		/* How big of a performance draw is this? Would it be worth letting users know? */
		if (hasGamepadApi && !pollFailed) {
			this.gamepads = [];
			for (var i = 0; i < navigatorList.length; ++i) {
				if (navigatorList[i] && navigatorList[i].connected !== false) {
					this.gamepads.push(navigatorList[i]);
				}
			}
		} else if (pollFailed) {
			// Release stale buttons instead of leaving the game stuck pressed.
			this.gamepads = [];
		} else {
			this.gamepads = this.gamepads.filter(function (gamepad) {
				return gamepad && gamepad.connected !== false;
			});
		}
		if (pollFailed) {
			this.gamepadCaptureStates = {};
			this.gamepadCaptureReady = false;
		} else {
			this.captureGamepadMapping();
			this.syncSelectedGamepadProfile();
			if (
				this.remappingGamepadProfileId &&
				!this.getGamepadByProfileId(this.remappingGamepadProfileId)
			) {
				this.cancelRemapping();
			}
		}
		this.updateGamepadState();
		this.notifyGamepadChange();
	}
	setGamepadDown(value) {
		if (typeof document !== "undefined" && document.hidden) {
			value = 0x03ff;
		}
		var previousDown = this.currentDown;
		this.gamepadDown = value & 0x03ff;
		this.updateCurrentDown(previousDown);
	}
	updateCurrentDown(previousDown) {
		this.currentDown = this.keyboardDown & this.gamepadDown;
		if (previousDown !== this.currentDown) {
			this.notifyInputChange(previousDown);
		}
	}
	registerHandlers() {
		window.addEventListener(
			"keydown",
			this.keyboardHandler.bind(this),
			true
		);
		window.addEventListener("keyup", this.keyboardHandler.bind(this), true);
		window.addEventListener(
			"blur",
			this.keyboardBlurHandler.bind(this),
			true
		);
		if (typeof document !== "undefined" && document.addEventListener) {
			document.addEventListener(
				"visibilitychange",
				this.visibilityChangeHandler.bind(this),
				true
			);
		}

		window.addEventListener(
			"gamepadconnected",
			this.gamepadConnectHandler.bind(this),
			true
		);
		window.addEventListener(
			"mozgamepadconnected",
			this.gamepadConnectHandler.bind(this),
			true
		);
		window.addEventListener(
			"webkitgamepadconnected",
			this.gamepadConnectHandler.bind(this),
			true
		);

		window.addEventListener(
			"gamepaddisconnected",
			this.gamepadDisconnectHandler.bind(this),
			true
		);
		window.addEventListener(
			"mozgamepaddisconnected",
			this.gamepadDisconnectHandler.bind(this),
			true
		);
		window.addEventListener(
			"webkitgamepaddisconnected",
			this.gamepadDisconnectHandler.bind(this),
			true
		);
	}
	// keyId is ["A", "B", "SELECT", "START", "RIGHT", "LEFT", "UP", "DOWN", "R", "L"]
	initKeycodeRemap(keyId) {
		if (!this.isValidKeyId(keyId)) {
			return false;
		}
		this.remappingGamepadId = "";
		this.remappingGamepadProfileId = "";
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.releaseKeyboardInputs();
		this.remappingKeyId = keyId;
		this.notifyMappingChange();
		return true;
	}
	initGamepadRemap(keyId) {
		if (!this.isValidKeyId(keyId)) {
			return false;
		}
		this.remappingKeyId = "";
		this.syncSelectedGamepadProfile();
		this.remappingGamepadId = keyId;
		this.remappingGamepadProfileId = this.selectedGamepadProfileId;
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.notifyMappingChange();
		return true;
	}
	// keyId is ["A", "B", "SELECT", "START", "RIGHT", "LEFT", "UP", "DOWN", "R", "L"]
	remapKeycode(keyId, keycode) {
		if (!this.isValidKeyId(keyId) || !this.isValidKeycode(keycode)) {
			return false;
		}
		this.releaseKeyboardInputs();
		this.setKeycode(keyId, keycode);
		if (this.remappingKeyId === keyId) {
			this.remappingKeyId = "";
		}
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
	remapGamepadBinding(keyId, mapping, gamepad) {
		if (!this.isValidKeyId(keyId) || !this.isValidGamepadMapping(mapping)) {
			return false;
		}
		var normalizedMapping = {
			type: mapping.type,
			index: mapping.index,
			direction: mapping.direction
		};
		var profileId = gamepad ? this.getGamepadProfileId(gamepad) : "";
		if (profileId) {
			if (!this.gamepadProfiles[profileId]) {
				this.gamepadProfiles[profileId] = Object.create(null);
			}
			this.gamepadProfiles[profileId][keyId] = normalizedMapping;
		} else {
			this.gamepadMappings[keyId] = normalizedMapping;
			this.gamepadManualMapping = true;
			this.gamepadManualMappings[keyId] = true;
		}
		if (this.remappingGamepadId === keyId) {
			this.remappingGamepadId = "";
		}
		this.remappingGamepadProfileId = "";
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
}
