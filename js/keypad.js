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
		this.GAMEPAD_AXIS_THRESHOLD = 0.5;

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
		this.gamepadMappings = this.getDefaultGamepadMappings();
		this.mappingStorageKey = "gbajs2.inputMappings";
		this.onMappingChange = null;
		this.remappingKeyId = "";
		this.remappingGamepadId = "";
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
				mapping.index < 4 &&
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
			var ids = this.getKeyIds();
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
					this.gamepadMappings[keyId] = this.cloneGamepadMapping(
						stored.gamepad[keyId]
					);
				}
			}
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
			for (var i = 0; i < ids.length; ++i) {
				keyboard[ids[i]] = this.getKeycode(ids[i]);
			}
			window.localStorage.setItem(
				this.mappingStorageKey,
				JSON.stringify({
					keyboard: keyboard,
					gamepad: this.gamepadMappings
				})
			);
		} catch (error) {
			// Mapping changes remain active for this session if storage is unavailable.
		}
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
		this.gamepadMappings = this.getDefaultGamepadMappings();
		this.remappingKeyId = "";
		this.remappingGamepadId = "";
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
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.notifyMappingChange();
	}
	keyboardHandler(e) {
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
	gamepadHandler(gamepad) {
		this.setGamepadDown(~this.getGamepadInput(gamepad) & 0x03ff);
	}
	getGamepadInput(gamepad) {
		if (!gamepad || gamepad.connected === false) {
			return 0;
		}
		// Button and axis indices are only defined for the standard layout.
		// An empty mapping is common in older browsers, so retain their legacy
		// index-based behavior while avoiding guesses for explicit custom maps.
		if (gamepad.mapping && gamepad.mapping !== "standard") {
			return 0;
		}

		var value = 0;
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.LEFT)) {
			value |= 1 << this.LEFT;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.UP)) {
			value |= 1 << this.UP;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.RIGHT)) {
			value |= 1 << this.RIGHT;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.DOWN)) {
			value |= 1 << this.DOWN;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.START)) {
			value |= 1 << this.START;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.SELECT)) {
			value |= 1 << this.SELECT;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.A)) {
			value |= 1 << this.A;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.B)) {
			value |= 1 << this.B;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.L)) {
			value |= 1 << this.L;
		}
		if (this.isGamepadMappingPressed(gamepad, this.gamepadMappings.R)) {
			value |= 1 << this.R;
		}

		return value;
	}
	isGamepadMappingPressed(gamepad, mapping) {
		if (!this.isValidGamepadMapping(mapping)) {
			return false;
		}
		if (mapping.type === "button") {
			return (
				this.isButtonPressed((gamepad.buttons || [])[mapping.index]) ||
				(mapping.alternate &&
					this.isGamepadMappingPressed(gamepad, mapping.alternate))
			);
		}
		return (
			this.isAxisPressed(
				(gamepad.axes || [])[mapping.index],
				mapping.direction
			) ||
			(mapping.alternate &&
				this.isGamepadMappingPressed(gamepad, mapping.alternate))
		);
	}
	isAxisPressed(axis, direction) {
		if (typeof axis !== "number" || !isFinite(axis)) {
			return false;
		}
		return direction < 0
			? axis < -this.GAMEPAD_AXIS_THRESHOLD
			: axis > this.GAMEPAD_AXIS_THRESHOLD;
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
							this.gamepadCaptureRelease.mapping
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
			(gamepad.mapping && gamepad.mapping !== "standard")
		) {
			return null;
		}
		var buttons = gamepad.buttons || [];
		var axes = gamepad.axes || [];
		var snapshot = { buttons: [], axes: [] };
		for (var i = 0; i < buttons.length; ++i) {
			snapshot.buttons[i] = this.isButtonPressed(buttons[i]);
		}
		for (var j = 0; j < axes.length; ++j) {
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
			if (this.gamepadCaptureReady) {
				for (
					var buttonIndex = 0;
					buttonIndex < snapshot.buttons.length && buttonIndex < 64;
					++buttonIndex
				) {
					if (
						snapshot.buttons[buttonIndex] &&
						(!previous || !previous.buttons[buttonIndex])
					) {
						var buttonMapping = {
							type: "button",
							index: buttonIndex
						};
						if (
							this.remapGamepadBinding(
								this.remappingGamepadId,
								buttonMapping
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
					axisIndex < snapshot.axes.length && axisIndex < 4;
					++axisIndex
				) {
					var axis = snapshot.axes[axisIndex];
					var direction =
						axis < -this.GAMEPAD_AXIS_THRESHOLD
							? -1
							: axis > this.GAMEPAD_AXIS_THRESHOLD
								? 1
								: 0;
					var previousAxis = previous ? previous.axes[axisIndex] || 0 : 0;
					var previousDirection =
						previousAxis < -this.GAMEPAD_AXIS_THRESHOLD
							? -1
							: previousAxis > this.GAMEPAD_AXIS_THRESHOLD
								? 1
								: 0;
					if (direction && direction !== previousDirection) {
						var axisMapping = {
							type: "axis",
							index: axisIndex,
							direction: direction
						};
						if (
							this.remapGamepadBinding(
								this.remappingGamepadId,
								axisMapping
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
		this.updateGamepadState();
	}
	pollGamepads() {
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
		}
		this.updateGamepadState();
	}
	setGamepadDown(value) {
		var previousDown = this.currentDown;
		this.gamepadDown = value & 0x03ff;
		this.updateCurrentDown(previousDown);
	}
	updateCurrentDown(previousDown) {
		this.currentDown = this.keyboardDown & this.gamepadDown;
		this.notifyInputChange(previousDown);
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
		this.remappingGamepadId = keyId;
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
	remapGamepadBinding(keyId, mapping) {
		if (!this.isValidKeyId(keyId) || !this.isValidGamepadMapping(mapping)) {
			return false;
		}
		this.gamepadMappings[keyId] = {
			type: mapping.type,
			index: mapping.index,
			direction: mapping.direction
		};
		if (this.remappingGamepadId === keyId) {
			this.remappingGamepadId = "";
		}
		this.gamepadCaptureReady = false;
		this.gamepadCaptureStates = {};
		this.saveInputMappings();
		this.notifyMappingChange();
		return true;
	}
}
