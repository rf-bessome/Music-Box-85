'use strict';

/*
 * MusicBox — клиент библиотеки файлов.
 * API: HTTP-сервис ФайлыAPI (rootUrl files) опубликованной базы MusicBox85.
 * Авторизация: Basic, креды живут в sessionStorage текущей вкладки.
 */
const API_BASE = 'https://repo.dev1c.tech/musicbox85/hs/files';

const STORAGE_KEY = 'musicbox.auth';
const PAGE_LIMIT = 1000;

const state = {
	auth: null,
	files: [],
	selected: new Set(),
	audioUrl: null,
	currentFile: null,
	hoverFile: null,
	loading: false
};

const el = {
	loginScreen: document.getElementById('login-screen'),
	loginForm: document.getElementById('login-form'),
	loginUser: document.getElementById('login-user'),
	loginPassword: document.getElementById('login-password'),
	loginSubmit: document.getElementById('login-submit'),
	loginError: document.getElementById('login-error'),
	app: document.getElementById('app'),
	search: document.getElementById('search'),
	extension: document.getElementById('extension'),
	refresh: document.getElementById('refresh'),
	logout: document.getElementById('logout'),
	status: document.getElementById('status'),
	selectionInfo: document.getElementById('selection-info'),
	selectedCount: document.getElementById('selected-count'),
	downloadSelected: document.getElementById('download-selected'),
	clearSelection: document.getElementById('clear-selection'),
	body: document.getElementById('files-body'),
	empty: document.getElementById('empty'),
	checkAll: document.getElementById('check-all'),
	audio: document.getElementById('audio'),
	playerTitle: document.getElementById('player-title'),
	playerSub: document.getElementById('player-sub'),
	coverPreview: document.getElementById('cover-preview'),
	coverImage: document.getElementById('cover-preview-img')
};

/* ---------- Авторизация ---------- */

function toBase64(text) {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}

function makeAuthHeader(login, password) {
	return 'Basic ' + toBase64(login + ':' + password);
}

function saveAuth(header, login) {
	state.auth = header;
	sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ header: header, login: login }));
}

function restoreAuth() {
	const raw = sessionStorage.getItem(STORAGE_KEY);
	if (!raw) {
		return false;
	}
	try {
		const saved = JSON.parse(raw);
		if (saved && saved.header) {
			state.auth = saved.header;
			return true;
		}
	} catch (error) {
		sessionStorage.removeItem(STORAGE_KEY);
	}
	return false;
}

function clearAuth() {
	state.auth = null;
	sessionStorage.removeItem(STORAGE_KEY);
}

function showLogin(message) {
	el.app.hidden = true;
	el.loginScreen.hidden = false;
	el.loginError.textContent = message || '';
	el.loginError.hidden = !message;
	el.loginPassword.value = '';
	el.loginPassword.focus();
}

function showApp() {
	el.loginScreen.hidden = true;
	el.app.hidden = false;
}

/* ---------- Запросы к API ---------- */

async function apiFetch(path, options) {
	const settings = Object.assign({ headers: {} }, options || {});
	settings.headers = Object.assign({}, settings.headers, {
		'Authorization': state.auth
	});

	const response = await fetch(API_BASE + path, settings);

	if (response.status === 401) {
		clearAuth();
		showLogin('Неверный логин или пароль');
		throw new Error('unauthorized');
	}
	return response;
}

async function readError(response) {
	try {
		const data = await response.json();
		return data.error || ('HTTP ' + response.status);
	} catch (error) {
		return 'HTTP ' + response.status;
	}
}

/* ---------- Список файлов ---------- */

function buildQuery() {
	const params = new URLSearchParams();
	params.set('limit', String(PAGE_LIMIT));

	const search = el.search.value.trim();
	if (search) {
		params.set('q', search);
	}
	const extension = el.extension.value;
	if (extension) {
		params.set('extension', extension);
	}
	return '?' + params.toString();
}

async function loadFiles() {
	if (state.loading) {
		return;
	}
	state.loading = true;
	el.status.textContent = 'Загрузка…';

	try {
		const response = await apiFetch(buildQuery());
		if (!response.ok) {
			el.status.textContent = 'Ошибка: ' + await readError(response);
			return;
		}
		const files = await response.json();
		state.files = Array.isArray(files) ? files : [];
		pruneSelection();
		render();
	} catch (error) {
		if (error.message !== 'unauthorized') {
			el.status.textContent = 'Ошибка сети: ' + error.message;
		}
	} finally {
		state.loading = false;
	}
}

function pruneSelection() {
	const known = new Set(state.files.map(function (file) { return file.id; }));
	state.selected.forEach(function (id) {
		if (!known.has(id)) {
			state.selected.delete(id);
		}
	});
}

/* ---------- Отрисовка ---------- */

function formatSize(bytes) {
	if (typeof bytes !== 'number' || isNaN(bytes)) {
		return '';
	}
	const units = ['Б', 'КБ', 'МБ', 'ГБ'];
	let value = bytes;
	let index = 0;
	while (value >= 1024 && index < units.length - 1) {
		value /= 1024;
		index++;
	}
	return (index === 0 ? value : value.toFixed(1)) + ' ' + units[index];
}

function formatDate(iso) {
	if (!iso) {
		return '';
	}
	const date = new Date(iso);
	if (isNaN(date.getTime())) {
		return iso;
	}
	return date.toLocaleString('ru-RU', {
		day: '2-digit', month: '2-digit', year: 'numeric',
		hour: '2-digit', minute: '2-digit'
	});
}

function render() {
	el.body.textContent = '';

	const fragment = document.createDocumentFragment();
	for (const file of state.files) {
		fragment.appendChild(renderRow(file));
	}
	el.body.appendChild(fragment);

	const total = state.files.length;
	el.empty.hidden = total > 0;
	el.status.textContent = total >= PAGE_LIMIT
		? 'Показано ' + total + ' (лимит выдачи, уточните поиск)'
		: 'Файлов: ' + total;

	updateSelectionInfo();
}

function renderRow(file) {
	const row = document.createElement('tr');

	const checkCell = document.createElement('td');
	const checkbox = document.createElement('input');
	checkbox.type = 'checkbox';
	checkbox.checked = state.selected.has(file.id);
	checkbox.addEventListener('change', function () {
		if (checkbox.checked) {
			state.selected.add(file.id);
		} else {
			state.selected.delete(file.id);
		}
		updateSelectionInfo();
	});
	checkCell.appendChild(checkbox);
	row.appendChild(checkCell);

	const nameCell = document.createElement('td');
	const nameDiv = document.createElement('div');
	nameDiv.className = 'file-name';
	nameDiv.textContent = file.name || file.id;
	const metaDiv = document.createElement('div');
	metaDiv.className = 'file-meta';
	metaDiv.textContent = (file.extension || '').toUpperCase() +
		(file.hashMD5 ? ' · MD5 ' + file.hashMD5.substring(0, 8) : '');
	nameCell.appendChild(nameDiv);
	nameCell.appendChild(metaDiv);
	row.appendChild(nameCell);

	const ownerCell = document.createElement('td');
	ownerCell.textContent = file.owner && file.owner.presentation ? file.owner.presentation : '';
	row.appendChild(ownerCell);

	const sizeCell = document.createElement('td');
	sizeCell.className = 'col-size';
	sizeCell.textContent = formatSize(file.size);
	row.appendChild(sizeCell);

	const dateCell = document.createElement('td');
	dateCell.className = 'col-date';
	dateCell.textContent = formatDate(file.created);
	row.appendChild(dateCell);

	const actionsCell = document.createElement('td');
	actionsCell.className = 'col-actions';

	const playButton = document.createElement('button');
	playButton.type = 'button';
	playButton.className = 'btn-icon';
	playButton.title = 'Слушать';
	playButton.textContent = '▶';
	playButton.addEventListener('click', function () { playFile(file); });
	actionsCell.appendChild(playButton);

	const downloadButton = document.createElement('button');
	downloadButton.type = 'button';
	downloadButton.className = 'btn-icon';
	downloadButton.title = 'Скачать';
	downloadButton.textContent = '⤓';
	downloadButton.addEventListener('click', function () { downloadFile(file); });
	actionsCell.appendChild(downloadButton);

	row.appendChild(actionsCell);

	if (file.owner && file.owner.id) {
		row.addEventListener('mouseenter', function (event) { showCoverPreview(file, event); });
		row.addEventListener('mousemove', moveCoverPreview);
		row.addEventListener('mouseleave', hideCoverPreview);
	}

	return row;
}

/* ---------- Подсказка с обложкой ---------- */

const coverCache = new Map();

function loadCover(ownerId) {
	if (!coverCache.has(ownerId)) {
		coverCache.set(ownerId, (async function () {
			try {
				const response = await apiFetch('/cover?id=' + encodeURIComponent(ownerId));
				if (!response.ok) {
					return null;
				}
				return URL.createObjectURL(await response.blob());
			} catch (error) {
				return null;
			}
		})());
	}
	return coverCache.get(ownerId);
}

async function showCoverPreview(file, event) {
	state.hoverFile = file;
	const url = await loadCover(file.owner.id);
	if (!url || state.hoverFile !== file) {
		return;
	}
	el.coverImage.src = url;
	el.coverPreview.hidden = false;
	moveCoverPreview(event);
}

function moveCoverPreview(event) {
	if (el.coverPreview.hidden || !event) {
		return;
	}
	const offset = 18;
	const width = el.coverPreview.offsetWidth || Math.round(window.innerWidth / 5);
	const height = el.coverPreview.offsetHeight || Math.round(window.innerHeight / 5);
	let left = event.clientX + offset;
	let top = event.clientY + offset;
	if (left + width > window.innerWidth - 8) {
		left = Math.max(8, event.clientX - width - offset);
	}
	if (top + height > window.innerHeight - 8) {
		top = Math.max(8, event.clientY - height - offset);
	}
	el.coverPreview.style.left = left + 'px';
	el.coverPreview.style.top = top + 'px';
}

function hideCoverPreview() {
	state.hoverFile = null;
	el.coverPreview.hidden = true;
	el.coverImage.removeAttribute('src');
}

function clearCoverCache() {
	coverCache.forEach(function (promise) {
		promise.then(function (url) {
			if (url) {
				URL.revokeObjectURL(url);
			}
		});
	});
	coverCache.clear();
}

function updateSelectionInfo() {
	const count = state.selected.size;
	el.selectionInfo.hidden = count === 0;
	el.selectedCount.textContent = String(count);

	const allChecked = state.files.length > 0 && count === state.files.length;
	el.checkAll.checked = allChecked;
	el.checkAll.indeterminate = count > 0 && !allChecked;
}

/* ---------- Содержимое файлов ---------- */

function fileNameForDownload(file) {
	const base = file.name || file.id;
	const extension = file.extension ? '.' + file.extension : '';
	return base + extension;
}

async function fetchContent(file) {
	const response = await apiFetch('/' + encodeURIComponent(file.id) + '/content');
	if (!response.ok) {
		throw new Error(await readError(response));
	}
	return response.blob();
}

async function downloadFile(file) {
	try {
		el.status.textContent = 'Скачивание: ' + fileNameForDownload(file);
		const blob = await fetchContent(file);
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = fileNameForDownload(file);
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
		el.status.textContent = 'Скачано: ' + fileNameForDownload(file);
	} catch (error) {
		if (error.message !== 'unauthorized') {
			el.status.textContent = 'Ошибка скачивания: ' + error.message;
		}
	}
}

async function downloadSelected() {
	const files = state.files.filter(function (file) {
		return state.selected.has(file.id);
	});
	if (files.length === 0) {
		return;
	}
	if (files.length > 5) {
		const proceed = confirm('Скачать ' + files.length + ' файлов? Браузер может запросить ' +
			'разрешение на несколько загрузок подряд.');
		if (!proceed) {
			return;
		}
	}

	el.downloadSelected.disabled = true;
	try {
		let index = 0;
		for (const file of files) {
			index++;
			el.status.textContent = 'Скачивание ' + index + ' из ' + files.length + ': ' +
				fileNameForDownload(file);
			await downloadFile(file);
			await new Promise(function (resolve) { setTimeout(resolve, 400); });
		}
		el.status.textContent = 'Готово: скачано ' + files.length;
	} finally {
		el.downloadSelected.disabled = false;
	}
}

async function playFile(file) {
	try {
		el.playerTitle.textContent = file.name || file.id;
		el.playerSub.textContent = 'Загрузка…';
		const blob = await fetchContent(file);

		if (state.audioUrl) {
			URL.revokeObjectURL(state.audioUrl);
		}
		state.audioUrl = URL.createObjectURL(blob);
		state.currentFile = file;

		el.audio.src = state.audioUrl;
		el.audio.play();
		el.playerSub.textContent = (file.owner && file.owner.presentation
			? file.owner.presentation + ' · ' : '') + formatSize(file.size);
	} catch (error) {
		if (error.message !== 'unauthorized') {
			el.playerSub.textContent = 'Ошибка: ' + error.message;
		}
	}
}

/* ---------- События ---------- */

function debounce(fn, delay) {
	let timer = null;
	return function () {
		clearTimeout(timer);
		timer = setTimeout(fn, delay);
	};
}

el.loginForm.addEventListener('submit', async function (event) {
	event.preventDefault();
	const login = el.loginUser.value.trim();
	const password = el.loginPassword.value;

	if (!login) {
		el.loginError.textContent = 'Укажите пользователя';
		el.loginError.hidden = false;
		return;
	}

	el.loginSubmit.disabled = true;
	el.loginError.hidden = true;

	try {
		saveAuth(makeAuthHeader(login, password), login);
		const response = await apiFetch('?limit=1');
		if (!response.ok) {
			throw new Error(await readError(response));
		}
		showApp();
		await loadFiles();
	} catch (error) {
		if (error.message === 'unauthorized') {
			el.loginError.textContent = 'Неверный логин или пароль';
		} else {
			el.loginError.textContent = 'Не удалось подключиться: ' + error.message;
		}
		el.loginError.hidden = false;
		clearAuth();
	} finally {
		el.loginSubmit.disabled = false;
	}
});

el.search.addEventListener('input', debounce(loadFiles, 350));
el.extension.addEventListener('change', loadFiles);
el.refresh.addEventListener('click', loadFiles);

el.logout.addEventListener('click', function () {
	clearAuth();
	state.files = [];
	state.selected.clear();
	hideCoverPreview();
	clearCoverCache();
	if (state.audioUrl) {
		URL.revokeObjectURL(state.audioUrl);
		state.audioUrl = null;
	}
	el.audio.removeAttribute('src');
	showLogin('');
});

el.checkAll.addEventListener('change', function () {
	if (el.checkAll.checked) {
		state.files.forEach(function (file) { state.selected.add(file.id); });
	} else {
		state.selected.clear();
	}
	render();
});

el.clearSelection.addEventListener('click', function () {
	state.selected.clear();
	render();
});

el.downloadSelected.addEventListener('click', downloadSelected);

/* ---------- Старт ---------- */

if (restoreAuth()) {
	showApp();
	loadFiles();
} else {
	showLogin('');
}
