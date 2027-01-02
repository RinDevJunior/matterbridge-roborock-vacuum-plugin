const REFRESH_MS = 5000;
const RETRY_MS = 30_000;
const FETCH_TIMEOUT_MS = 15_000;
const LOW_BATTERY = 20;

const byId = (id) => document.getElementById(id);

/** Builds an element. Text only ever goes in through textContent, so data is never read as markup. */
function el(tag, className, ...children) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	// append() turns a string into a text node
	node.append(...children.filter(Boolean));
	return node;
}

function textEl(tag, className, text) {
	const node = el(tag, className);
	node.textContent = text;
	return node;
}

function noticeBox(notice, className) {
	const box = el('div', className, textEl('h2', '', notice.title), textEl('p', '', notice.text));
	if (notice.steps.length > 0) box.append(el('ol', '', ...notice.steps.map((step) => textEl('li', '', step))));
	return box;
}

function batteryRow(battery) {
	const fill = el('i', battery !== null && battery < LOW_BATTERY ? 'low' : '');
	fill.style.width = `${battery ?? 0}%`;
	const value = battery === null ? 'Not known' : `${battery}%`;
	return el('div', 'battery', 'Battery', el('div', 'bar', fill), value);
}

function card(vacuum) {
	const details = el('dl', '');
	const addDetail = (label, value, className = '') => {
		if (value) details.append(textEl('dt', '', label), textEl('dd', className, value));
	};
	addDetail('Connection', vacuum.connection.label, `dot ${vacuum.connection.tone}`);
	addDetail('Last update', vacuum.lastHeard);
	addDetail('Cleaning mode', vacuum.cleaningMode);
	addDetail('Dock', vacuum.dock);
	addDetail('Firmware', vacuum.firmware);

	return el(
		'article',
		'card',
		textEl('h2', '', vacuum.name),
		textEl('div', 'model', vacuum.productName ?? vacuum.model),
		textEl('p', vacuum.stateTone === 'bad' ? 'state bad' : 'state', vacuum.state),
		textEl('div', 'where', vacuum.detail ?? ''),
		batteryRow(vacuum.battery),
		vacuum.error ? el('div', 'note bad-box', textEl('strong', '', vacuum.error)) : null,
		details,
	);
}

function drawVacuums(data) {
	const content = [];
	if (data.notice) {
		content.push(noticeBox(data.notice, data.state === 'starting' ? 'empty note' : 'empty note warn-box'));
	} else if (data.vacuums.length === 0) {
		content.push(el('div', 'empty note', textEl('p', '', 'No vacuums to show.')));
	} else {
		content.push(el('div', 'cards', ...data.vacuums.map(card)));
	}
	for (const vacuum of data.missing) {
		content.push(el('div', 'note below', textEl('strong', '', vacuum.name), textEl('p', '', vacuum.reason)));
	}
	byId('vacuums').replaceChildren(...content);
}

function floorTable(vacuumName, floor) {
	const head = el('tr', '', textEl('th', '', 'Room'), textEl('th', '', 'Room number'));
	const rows = floor.rooms.map((room) =>
		el('tr', '', textEl('td', '', room.name), textEl('td', '', String(room.number ?? '-'))),
	);
	const owner = floor.current ? `${vacuumName} (current floor)` : vacuumName;
	return el(
		'div',
		'floor',
		el('h2', '', `${floor.name} `, textEl('span', '', owner)),
		el('div', 'table', el('table', '', el('thead', '', head), el('tbody', '', ...rows))),
	);
}

function drawRooms(data) {
	const content = data.rooms.flatMap(({ vacuum, floors }) => {
		if (floors.length === 0) {
			return [el('div', 'note floor', textEl('strong', '', vacuum), textEl('p', '', 'No rooms known yet'))];
		}
		return floors.map((floor) => floorTable(vacuum, floor));
	});
	if (content.length === 0) content.push(el('div', 'empty note', textEl('p', '', 'No rooms to show.')));
	byId('rooms').replaceChildren(...content);
}

function drawReport(report) {
	const pre = byId('text');
	if (pre.textContent === report) return;
	// Replacing the text would drop what the user is about to copy
	const selection = window.getSelection();
	if (selection && !selection.isCollapsed && selection.containsNode(pre, true)) return;
	pre.textContent = report;
}

/** Follows the theme of the Matterbridge page around us; without one the device setting applies. */
function applyTheme() {
	let theme = null;
	try {
		if (window.parent !== window) theme = window.parent.document.body.getAttribute('frontend-theme');
	} catch {
		theme = null; // the surrounding page is from another address
	}
	if (theme === null) {
		delete document.documentElement.dataset.theme;
	} else {
		document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
	}
}

let lastAnswer = '';
let isBusy = false;
let timer;

function showProblem(message) {
	const box = byId('problem');
	box.textContent = message;
	box.hidden = !message;
	if (message && !lastAnswer) byId('summary').textContent = 'No data yet';
}

function describeFailure(status) {
	if (status === 401) return 'Please log in to Matterbridge. Keep its page open in this browser, then come back here.';
	if (status === 503) return 'The plugin is not running. It may be restarting.';
	return 'The plugin could not answer. Look in the Matterbridge log.';
}

/** Returns true when the page got its data. */
async function load() {
	let response;
	try {
		response = await fetch('./api/status', { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
	} catch {
		showProblem('Cannot reach Matterbridge.');
		return false;
	}
	if (!response.ok) {
		showProblem(describeFailure(response.status));
		return false;
	}

	try {
		const answer = await response.text();
		const data = JSON.parse(answer);
		if (answer !== lastAnswer) {
			byId('summary').textContent = data.summary;
			byId('version').textContent = `Plugin ${data.version}`;
			drawVacuums(data);
			drawRooms(data);
			lastAnswer = answer;
		}
		drawReport(data.report);
		showProblem('');
		return true;
	} catch {
		showProblem(describeFailure(response.status));
		return false;
	}
}

async function refresh() {
	if (isBusy) return;
	isBusy = true;
	clearTimeout(timer);
	applyTheme();
	const worked = await load();
	isBusy = false;
	if (!document.hidden) timer = setTimeout(refresh, worked ? REFRESH_MS : RETRY_MS);
}

const tabs = [...document.querySelectorAll('[role=tab]')];

function openTab(tab) {
	for (const other of tabs) {
		const isOpen = other === tab;
		other.setAttribute('aria-selected', String(isOpen));
		other.tabIndex = isOpen ? 0 : -1;
		byId(other.getAttribute('aria-controls')).hidden = !isOpen;
	}
}

for (const [index, tab] of tabs.entries()) {
	tab.addEventListener('click', () => openTab(tab));
	tab.addEventListener('keydown', (event) => {
		const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!step) return;
		const next = tabs[(index + step + tabs.length) % tabs.length];
		openTab(next);
		next.focus();
	});
}

async function copyReport() {
	const pre = byId('text');
	const done = byId('copied');
	// navigator.clipboard is missing on a plain http:// address, which is the usual case
	if (navigator.clipboard) {
		try {
			await navigator.clipboard.writeText(pre.textContent);
			done.textContent = 'Copied';
			return;
		} catch {
			// fall back to copying the selection
		}
	}
	window.getSelection().selectAllChildren(pre);
	done.textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl+C or Cmd+C to copy.';
}

byId('copy').addEventListener('click', copyReport);
document.addEventListener('visibilitychange', () => {
	if (document.hidden) {
		clearTimeout(timer);
	} else {
		refresh();
	}
});
refresh();
