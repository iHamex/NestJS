(function () {
	"use strict";

	function initReadingProgress() {
		if (document.querySelector(".reading-progress")) return;

		var bar = document.createElement("div");
		bar.className = "reading-progress";
		bar.setAttribute("aria-hidden", "true");
		document.body.appendChild(bar);

		function update() {
			var root = document.documentElement;
			var scrollTop = window.pageYOffset || root.scrollTop;
			var height = root.scrollHeight - root.clientHeight;
			var progress = height > 0 ? (scrollTop / height) * 100 : 0;
			bar.style.width = Math.min(100, Math.max(0, progress)) + "%";
		}

		window.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);
		update();
	}

	// Mark links that leave the book so readers know what to expect.
	function markExternalLinks() {
		var links = document.querySelectorAll(".md-content a[href^='http']");
		links.forEach(function (link) {
			if (link.hostname === window.location.hostname) return;
			if (link.classList.contains("md-button")) return;
			if (link.querySelector(".book-external-icon")) return;

			var icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
			icon.setAttribute("class", "book-external-icon");
			icon.setAttribute("viewBox", "0 0 24 24");
			icon.setAttribute("width", "12");
			icon.setAttribute("height", "12");
			icon.setAttribute("aria-hidden", "true");
			icon.style.marginLeft = "0.3em";
			icon.style.opacity = "0.55";
			icon.style.verticalAlign = "middle";
			icon.innerHTML =
				'<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>';
			link.appendChild(icon);

			if (!link.hasAttribute("target")) {
				link.setAttribute("target", "_blank");
				link.setAttribute("rel", "noopener noreferrer");
			}
		});
	}

	function init() {
		initReadingProgress();
		markExternalLinks();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", init);
	} else {
		init();
	}

	// Material's instant loading publishes page changes on document$.
	if (typeof document$ !== "undefined" && document$.subscribe) {
		document$.subscribe(init);
	}
})();
