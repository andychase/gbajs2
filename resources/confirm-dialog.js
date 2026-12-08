(function (global) {
	var requests = [];
	var isOpen = false;

	function finishRequest(request, confirmed) {
		isOpen = false;
		request.resolve(confirmed);
		Promise.resolve().then(showNextRequest);
	}

	function showNextRequest() {
		if (isOpen || !requests.length) {
			return;
		}
	var request = requests.shift();
		var dialog = document.getElementById("confirm-dialog");
		var message = document.getElementById("confirm-dialog-message");
		var confirmButton = document.getElementById("confirm-dialog-confirm");
		var cancelButton = document.getElementById("confirm-dialog-cancel");
		if (
			!dialog || typeof dialog.showModal !== "function" ||
			!message || !confirmButton || !cancelButton
		) {
			var confirmed = false;
			try {
				confirmed = typeof global.confirm === "function" &&
					global.confirm(request.message);
			} catch (error) {
				confirmed = false;
			}
			request.resolve(!!confirmed);
			Promise.resolve().then(showNextRequest);
			return;
		}

		isOpen = true;
		message.textContent = request.message;
		confirmButton.textContent = request.confirmLabel;

		function onConfirm() {
			dialog.close("confirm");
		}

		function onCancel() {
			dialog.close("cancel");
		}

		function onClose() {
			dialog.removeEventListener("close", onClose);
			dialog.removeEventListener("cancel", onCancel);
			confirmButton.removeEventListener("click", onConfirm);
			cancelButton.removeEventListener("click", onCancel);
			finishRequest(request, dialog.returnValue === "confirm");
		}

		dialog.addEventListener("close", onClose);
		dialog.addEventListener("cancel", onCancel);
		confirmButton.addEventListener("click", onConfirm);
		cancelButton.addEventListener("click", onCancel);
		try {
			dialog.showModal();
			cancelButton.focus();
		} catch (error) {
			dialog.removeEventListener("close", onClose);
			dialog.removeEventListener("cancel", onCancel);
			confirmButton.removeEventListener("click", onConfirm);
			cancelButton.removeEventListener("click", onCancel);
			finishRequest(request, false);
		}
	}

	global.gbajs2Confirm = function (message, confirmLabel) {
		return new Promise(function (resolve) {
			requests.push({
				message: String(message || "确认继续此操作？"),
				confirmLabel: String(confirmLabel || "继续"),
				resolve: resolve
			});
			showNextRequest();
		});
	};
})(window);
