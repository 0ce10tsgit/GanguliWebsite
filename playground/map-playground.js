import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CARTO_KEY } from './carto-key.php';

const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);


const TILE_SIZE = 256;
const TILE_GRID = 4;
const CANVAS_PX = TILE_GRID * TILE_SIZE;
const VISUAL_TILE_GRID = isMobile ? 7 : 19;
const VISUAL_PX = VISUAL_TILE_GRID * TILE_SIZE;
const MASK_OFFSET = ((VISUAL_TILE_GRID - TILE_GRID) / 2) * TILE_SIZE;
const SCENE_SCALE = 0.052;
const GROUND_SIZE = CANVAS_PX * SCENE_SCALE;
const VISUAL_GROUND_SIZE = VISUAL_PX * SCENE_SCALE;
const DX8 = [-1, 0, 1, -1, 1, -1, 0, 1];
const DY8 = [-1, -1, -1, 0, 0, 1, 1, 1];
const FALLBACK_LOCATION = { lat: 42.33418545905304, lng: -71.0445458583231 };

const DEFAULT_ZOOM = 14;

// mirrors the landing page (js/map-config.js, map-processing.js, particle-traversal.js, map-scene.js)
const DEFAULT_SETTINGS = Object.freeze({
    particleCount: 55,
    spawnPointCount: isMobile ? 28 : 60,
    trailLength: 3,
    stepsPerFrame: 5,
    stepInterval: 5,
    spawnRadius: 120,
    spawnNearCenter: false,
    spawnTiles: 4,
    lifetimeMin: 300,
    lifetimeMax: 1000,
    loopMemory: 50,
    headSize: isMobile ? 0.7 : 0.5,
    headColor: isMobile ?  '#4d4d4d' : '#a7c1dd',
    trailRed: 0.81,
    trailGreen: 0.79,
    trailBlue: 0.93,
    trailFalloff: 2,
    forwardBias: 1.8,
    outwardBias: 0.4,
    repeatPenalty: 2,
    randomBias: 0.4,
    roadBrightnessMin: 60,
    roadBrightnessMax: 98,
    roadBlueTintMin: 17,
    roadBlueTintMax: 25,
    roadDilation: 1,
    blueGreySplit: 0.167,
    blueGreyMinBlue: 0.05,
    coastCleanup: 1,
    waterDespeckle: 1,
    killTolerance: 8,
    gapBridge: 4,
    autoRotateSpeed: 0.3,
    showRoadDebug: false,
    oceanHexes: true,
    hexSize: 1.2,
    hexAmount: 0.02,
    hexSpeed: 0.8,
    waveLength: 12,
    hexJitter: 0.4,
    shineAmount: 0.08,
    shineSharpness: 8,
    waveSmoothing: 0.5,
    hexColorHoldMs: 32,
    oceanColor: '#00040f',
    bgTriangles: true,
    unmatchedToBackground: true,
    fogOn: true,
    fogColor: '#ffffff',
    fogDensity: 0.006,
    cloudsOn: true,
    cloudCoverage: 0.53,
    cloudSoftness: 0.17,
    cloudSize: 75,
    cloudHeight: 10,
    cloudOpacity: 0.72,
    cloudSpeed: 2,
    cloudShadow: 0.76,
    cloudLightColor: '#ffd6ea',
    cloudShadeColor: '#b4bcff',
    sunriseOn: true,
    sunriseTopColor: '#ffc46b',
    sunriseBottomColor: '#ff8fb1',
    sunriseStrength: 0.45,
    sunGlow: 0.45,
    triSize: 1.5,
    triAmount: 0.08,
    triEdge: 0.04,
    triEdgeAmount: 0.04,
});

const LIMITS = Object.freeze({
    particleCount: { min: 1, max: isMobile ? 140 : 320, step: 1, integer: true },
    spawnPointCount: { min: 1, max: isMobile ? 120 : 240, step: 1, integer: true },
    trailLength: { min: 2, max: isMobile ? 24 : 40, step: 1, integer: true },
    stepsPerFrame: { min: 1, max: 8, step: 1, integer: true },
    stepInterval: { min: 1, max: 12, step: 1, integer: true },
    spawnRadius: { min: 10, max: 420, step: 1, integer: true },
    spawnTiles: { min: 1, max: 19, step: 1, integer: true },
    lifetimeMin: { min: 20, max: 4000, step: 10, integer: true },
    lifetimeMax: { min: 40, max: 6000, step: 10, integer: true },
    loopMemory: { min: 4, max: 240, step: 1, integer: true },
    forwardBias: { min: 0, max: 4, step: 0.05 },
    outwardBias: { min: -2, max: 2, step: 0.05 },
    repeatPenalty: { min: 0, max: 6, step: 0.05 },
    randomBias: { min: 0, max: 2, step: 0.05 },
    roadBrightnessMin: { min: 0, max: 120, step: 1, integer: true },
    roadBrightnessMax: { min: 1, max: 160, step: 1, integer: true },
    roadBlueTintMin: { min: 0, max: 60, step: 1, integer: true },
    roadBlueTintMax: { min: 0, max: 60, step: 1, integer: true },
    roadDilation: { min: 0, max: 5, step: 1, integer: true },
    blueGreySplit: { min: 0, max: 0.25, step: 0.001 },
    blueGreyMinBlue: { min: 0, max: 0.3, step: 0.005 },
    coastCleanup: { min: 0, max: 3, step: 1, integer: true },
    waterDespeckle: { min: 0, max: 2, step: 1, integer: true },
    killTolerance: { min: 0, max: 30, step: 1, integer: true },
    gapBridge: { min: 0, max: 20, step: 1, integer: true },
    headSize: { min: 0.05, max: 2, step: 0.01 },
    trailRed: { min: 0, max: 1, step: 0.01 },
    trailGreen: { min: 0, max: 1, step: 0.01 },
    trailBlue: { min: 0, max: 1, step: 0.01 },
    trailFalloff: { min: 0.2, max: 6, step: 0.1 },
    hexSize: { min: 0.2, max: 6, step: 0.05 },
    hexAmount: { min: 0, max: 0.15, step: 0.005 },
    hexSpeed: { min: 0, max: 4, step: 0.05 },
    waveLength: { min: 1, max: 60, step: 0.5 },
    hexJitter: { min: 0, max: 1, step: 0.01 },
    shineAmount: { min: 0, max: 0.5, step: 0.005 },
    shineSharpness: { min: 1, max: 40, step: 0.5 },
    waveSmoothing: { min: 0, max: 1, step: 0.01 },
    hexColorHoldMs: { min: 0, max: 200, step: 1 },
    fogDensity: { min: 0, max: 0.03, step: 0.0005 },
    cloudCoverage: { min: 0, max: 1, step: 0.01 },
    cloudSoftness: { min: 0.02, max: 0.5, step: 0.01 },
    cloudSize: { min: 10, max: 200, step: 1 },
    cloudHeight: { min: 1, max: 40, step: 0.5 },
    cloudOpacity: { min: 0, max: 1, step: 0.01 },
    cloudSpeed: { min: 0, max: 10, step: 0.1 },
    cloudShadow: { min: 0, max: 1, step: 0.01 },
    sunriseStrength: { min: 0, max: 0.8, step: 0.01 },
    sunGlow: { min: 0, max: 1.5, step: 0.01 },
    triSize: { min: 0.2, max: 8, step: 0.05 },
    triAmount: { min: 0, max: 0.08, step: 0.001 },
    triEdge: { min: 0, max: 0.3, step: 0.005 },
    triEdgeAmount: { min: 0, max: 0.1, step: 0.001 },
});

const CONTROL_GROUPS = [
    {
        title: 'Count',
        controls: [
            { key: 'particleCount', label: 'Particle count' },
            { key: 'spawnPointCount', label: 'Spawn points' },
            { key: 'trailLength', label: 'Trail length' },
            { key: 'spawnRadius', label: 'Spawn radius' },
            { key: 'spawnNearCenter', label: 'Center spawn pool', type: 'checkbox' },
            { key: 'spawnTiles', label: 'Spawn area (tiles)', help: 'particles spawn only on road inside this many center tiles; they can still roam out' },
        ],
    },
    {
        title: 'Motion',
        controls: [
            { key: 'stepsPerFrame', label: 'Steps per tick', help: 'road pixels advanced per update' },
            { key: 'stepInterval', label: 'Frame interval', help: 'ticks every N frames at 60fps; higher is slower' },
            { key: 'lifetimeMin', label: 'Life min', help: 'shortest run before respawn' },
            { key: 'lifetimeMax', label: 'Life max', help: 'longest run before respawn' },
            { key: 'loopMemory', label: 'Loop memory', help: 'recent pixels avoided' },
            { key: 'forwardBias', label: 'Forward bias', help: 'prefers continuing straight' },
            { key: 'outwardBias', label: 'Outward bias', help: 'pushes away from spawn' },
            { key: 'repeatPenalty', label: 'Repeat penalty', help: 'discourages backtracking' },
            { key: 'randomBias', label: 'Random bias', help: 'adds wander' },
        ],
    },
    {
        title: 'Road Mask',
        controls: [
            { key: 'roadBrightnessMin', label: 'Road min', help: 'darkest gray counted' },
            { key: 'roadBrightnessMax', label: 'Road max', help: 'lightest gray counted' },
            { key: 'roadBlueTintMin', label: 'Blue tint min', help: 'how blue vs. neutral gray (excludes buildings)' },
            { key: 'roadBlueTintMax', label: 'Blue tint max', help: 'upper bound on blue tint' },
            { key: 'roadDilation', label: 'Dilation', help: 'thickens detected roads' },
            { key: 'blueGreySplit', label: 'Water/road split', help: 'blue-grey with more green-over-red than this is water, less is road' },
            { key: 'blueGreyMinBlue', label: 'Blue-grey min', help: 'blue lean needed to count as water/road at all (keeps flat greys out)' },
            { key: 'coastCleanup', label: 'Coast cleanup', help: 'road within N px of original water becomes water (0 = off)' },
            { key: 'waterDespeckle', label: 'Water despeckle', help: 'display only: water bits thinner than 2N+1 px become road/background (0 = off)' },
            { key: 'gapBridge', label: 'Gap bridge', help: 'join unconnected road pieces closer than N px with a straight line (0 = off)' },
            { key: 'killTolerance', label: 'Kill tolerance', help: 'bridge-artifact filter — broken, to fix' },
            { key: 'showRoadDebug', label: 'Road debug', type: 'checkbox', help: 'show detected pixels' },
        ],
    },
    {
        title: 'Appearance',
        controls: [
            { key: 'headColor', label: 'Head color', type: 'color' },
            { key: 'headSize', label: 'Head size' },
            { key: 'trailRed', label: 'Trail red' },
            { key: 'trailGreen', label: 'Trail green' },
            { key: 'trailBlue', label: 'Trail blue' },
            { key: 'trailFalloff', label: 'Trail falloff', help: 'higher fades to the tail faster' },
        ],
    },
    {
        title: 'Ocean',
        controls: [
            { key: 'oceanColor', label: 'Ocean color', type: 'color', help: 'baseline the hexes flicker around' },
            { key: 'oceanHexes', label: 'Hexagons', type: 'checkbox', help: 'GPU shader on ocean pixels' },
            { key: 'hexSize', label: 'Hex size' },
            { key: 'hexAmount', label: 'Wave amount', help: 'how far hexes go up/down with the wave' },
            { key: 'hexSpeed', label: 'Wave speed', help: 'wave travels left to right (+x)' },
            { key: 'waveLength', label: 'Wave length', help: 'distance between peaks' },
            { key: 'hexJitter', label: 'Noise', help: 'per-hex offset from the wave' },
            { key: 'shineAmount', label: 'Shine', help: 'highlight on the wave peak' },
            { key: 'shineSharpness', label: 'Shine sharpness', help: 'higher means a thinner peak band' },
            { key: 'waveSmoothing', label: 'Anti-stutter', help: '0 = whole hexes step, 1 = smooth sweep' },
            { key: 'hexColorHoldMs', label: 'Color hold (ms)', help: 'minimum time between wave color updates; 0 updates every frame' },
        ],
    },
    {
        title: 'Background',
        controls: [
            { key: 'bgTriangles', label: 'Triangles', type: 'checkbox', help: 'GPU texture on background group pixels' },
            { key: 'unmatchedToBackground', label: 'Unmatched → background', type: 'checkbox', help: 'pixels in no group (not road, water, building) get the background color and triangles' },
            { key: 'triSize', label: 'Triangle size' },
            { key: 'triAmount', label: 'Shade variation', help: 'how different neighbouring triangles look' },
            { key: 'triEdge', label: 'Edge width' },
            { key: 'triEdgeAmount', label: 'Edge brightness' },
        ],
    },
    {
        title: 'Fog',
        controls: [
            { key: 'fogOn', label: 'Fog', type: 'checkbox', help: 'built-in distance fog on the map (particles stay clear)' },
            { key: 'fogColor', label: 'Fog color', type: 'color' },
            { key: 'fogDensity', label: 'Fog density', help: 'higher fades the far map sooner' },
        ],
    },
    {
        title: 'Clouds',
        controls: [
            { key: 'cloudsOn', label: 'Clouds', type: 'checkbox', help: 'baked once at load; per frame just texture reads' },
            { key: 'cloudCoverage', label: 'Coverage', help: 'how much of the sky is cloud' },
            { key: 'cloudSoftness', label: 'Softness', help: 'low = crisp puffy edges, high = hazy' },
            { key: 'cloudSize', label: 'Cloud size' },
            { key: 'cloudLightColor', label: 'Sunlit color', type: 'color' },
            { key: 'cloudShadeColor', label: 'Shaded color', type: 'color' },
            { key: 'cloudHeight', label: 'Cloud height', help: 'higher = more parallax and a further shadow' },
            { key: 'cloudOpacity', label: 'Cloud opacity' },
            { key: 'cloudSpeed', label: 'Wind speed' },
            { key: 'cloudShadow', label: 'Shadow strength', help: '0 turns shadows off' },
        ],
    },
    {
        title: 'Sunrise',
        controls: [
            { key: 'sunriseOn', label: 'Sunrise grade', type: 'checkbox', help: 'warm full-screen tint over everything' },
            { key: 'sunriseTopColor', label: 'Horizon color', type: 'color' },
            { key: 'sunriseBottomColor', label: 'Near color', type: 'color' },
            { key: 'sunriseStrength', label: 'Tint strength' },
            { key: 'sunGlow', label: 'Sun glow', help: '0 removes the glow' },
        ],
    },
];

const MASK_SETTING_KEYS = new Set([
    'spawnRadius',
    'spawnNearCenter',
    'roadBrightnessMin',
    'roadBrightnessMax',
    'roadBlueTintMin',
    'roadBlueTintMax',
    'roadDilation',
    'blueGreySplit',
    'blueGreyMinBlue',
    'coastCleanup',
    'gapBridge',
    'killTolerance',
]);

const settings = { ...DEFAULT_SETTINGS };
const controlsByKey = new Map();

const $status = document.getElementById('status');
const $readout = document.getElementById('map-readout');
const $lat = document.getElementById('lat-input');
const $lng = document.getElementById('lng-input');
const $zoom = document.getElementById('zoom-input');
const $pickerMap = document.getElementById('picker-map');
const $particleControls = document.getElementById('particle-controls');

function status(msg) {
    $status.textContent = msg;
}

function formatValue(value) {
    if (typeof value !== 'number') return value;
    return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/\.?0+$/, '');
}

function clampSetting(key, value) {
    const limit = LIMITS[key];
    if (!limit) return value;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return settings[key];
    const clamped = Math.min(limit.max, Math.max(limit.min, numeric));
    return limit.integer ? Math.round(clamped) : clamped;
}

function clampZoom(value) {
    const numeric = Number(value);
    return Math.min(16, Math.max(10, Number.isFinite(numeric) ? Math.round(numeric) : DEFAULT_ZOOM));
}

function readLocationInputs() {
    const lat = Number($lat.value);
    const lng = Number($lng.value);
    return {
        lat: Number.isFinite(lat) ? lat : FALLBACK_LOCATION.lat,
        lng: Number.isFinite(lng) ? lng : FALLBACK_LOCATION.lng,
        zoom: clampZoom($zoom.value),
    };
}

function setLocationInputs(lat, lng, zoom) {
    const point = normalizeLatLng(lat, lng);
    const safeZoom = clampZoom(zoom);
    $lat.value = point.lat.toFixed(6);
    $lng.value = point.lng.toFixed(6);
    $zoom.value = safeZoom;
    return { ...point, zoom: safeZoom };
}

function repairSettings() {
    if (settings.lifetimeMax <= settings.lifetimeMin) {
        settings.lifetimeMax = Math.min(LIMITS.lifetimeMax.max, settings.lifetimeMin + LIMITS.lifetimeMax.step);
    }
}

function syncControl(key) {
    const control = controlsByKey.get(key);
    if (!control) return;
    const value = settings[key];
    if (control.type === 'checkbox') {
        control.input.checked = Boolean(value);
        return;
    }
    if (control.type === 'color') {
        control.input.value = value;
        return;
    }
    control.range.value = value;
    control.number.value = formatValue(value);
}

function syncControls() {
    for (const key of controlsByKey.keys()) syncControl(key);
}

function applyImmediateSetting(key) {
    if (key === 'autoRotateSpeed') controls.autoRotateSpeed = settings.autoRotateSpeed;
    if (key === 'showRoadDebug') {
        if (settings.showRoadDebug && !roadDebugMesh) buildRoadDebugMesh();
        if (roadDebugMesh) roadDebugMesh.visible = settings.showRoadDebug;
    }
    if (key === 'oceanColor') {
        oceanRgb = hexToRgb(settings.oceanColor);
        scheduleDisplayRefresh();
    }
    if (key === 'unmatchedToBackground' || key === 'waterDespeckle') scheduleDisplayRefresh();
    if (key === 'fogOn' || key === 'fogColor' || key === 'fogDensity') applyFog();
    if (CLOUD_KEYS.has(key)) syncClouds();
    if (SUNRISE_KEYS.has(key)) syncSunrise();
    if (HEX_KEYS.has(key)) syncHexUniforms();
}

const SUNRISE_KEYS = new Set(['sunriseOn', 'sunriseTopColor', 'sunriseBottomColor', 'sunriseStrength', 'sunGlow']);
const CLOUD_KEYS = new Set(['cloudsOn', 'cloudCoverage', 'cloudSoftness', 'cloudSize', 'cloudLightColor', 'cloudShadeColor',
    'cloudHeight', 'cloudOpacity', 'cloudSpeed', 'cloudShadow']);

// three.js exponential fog: a few ALU ops per map fragment, no extra passes or textures.
// Particles use fog: false on their materials, so only the map fades.
const sceneFog = new THREE.FogExp2(0xffffff, 0.006);
function applyFog() {
    sceneFog.color.set(settings.fogColor);
    sceneFog.density = settings.fogDensity;
    scene.fog = settings.fogOn ? sceneFog : null;
}

// re-runs the GPU recolor, at most once per frame (color pickers fire continuously while dragging)
let displayRefreshPending = false;
function scheduleDisplayRefresh() {
    if (displayRefreshPending) return;
    displayRefreshPending = true;
    requestAnimationFrame(() => {
        displayRefreshPending = false;
        recolorMap();
    });
}

const HEX_KEYS = new Set([
    'oceanHexes', 'hexSize', 'hexAmount', 'hexSpeed', 'waveLength', 'hexJitter', 'shineAmount', 'shineSharpness', 'waveSmoothing',
    'bgTriangles', 'triSize', 'triAmount', 'triEdge', 'triEdgeAmount',
]);
const DISPLAY_ONLY_KEYS = new Set(['oceanColor', 'hexColorHoldMs', 'unmatchedToBackground', 'waterDespeckle', 'fogOn', 'fogColor', 'fogDensity', ...CLOUD_KEYS, ...SUNRISE_KEYS, ...HEX_KEYS]);

function updateSetting(key, rawValue, type) {
    if (type === 'checkbox') {
        settings[key] = Boolean(rawValue);
    } else if (type === 'color') {
        settings[key] = rawValue;
    } else {
        settings[key] = clampSetting(key, rawValue);
    }
    repairSettings();
    syncControls();
    applyImmediateSetting(key);
    if (DISPLAY_ONLY_KEYS.has(key)) return;
    scheduleRebuild(MASK_SETTING_KEYS.has(key));
}

function buildControls() {
    for (const group of CONTROL_GROUPS) {
        const groupEl = document.createElement('div');
        groupEl.className = 'control-group';

        const heading = document.createElement('h3');
        heading.textContent = group.title;
        groupEl.appendChild(heading);

        for (const def of group.controls) {
            const row = document.createElement('label');
            row.className = def.type === 'checkbox' ? 'control-row check-row' : 'control-row';

            const label = document.createElement('span');
            label.className = 'control-label';
            const labelText = document.createElement('span');
            labelText.textContent = def.label;
            label.appendChild(labelText);
            if (def.help) {
                const help = document.createElement('small');
                help.textContent = def.help;
                label.appendChild(help);
            }
            row.appendChild(label);

            if (def.type === 'checkbox') {
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = settings[def.key];
                input.addEventListener('change', () => updateSetting(def.key, input.checked, def.type));
                row.appendChild(input);
                controlsByKey.set(def.key, { type: def.type, input });
            } else if (def.type === 'color') {
                const input = document.createElement('input');
                input.type = 'color';
                input.value = settings[def.key];
                input.addEventListener('input', () => updateSetting(def.key, input.value, def.type));
                row.appendChild(input);
                controlsByKey.set(def.key, { type: def.type, input });
            } else {
                const grid = document.createElement('div');
                grid.className = 'control-row-grid';
                const limit = LIMITS[def.key];

                const range = document.createElement('input');
                range.type = 'range';
                range.min = limit.min;
                range.max = limit.max;
                range.step = limit.step;
                range.value = settings[def.key];

                const number = document.createElement('input');
                number.type = 'number';
                number.min = limit.min;
                number.max = limit.max;
                number.step = limit.step;
                number.value = formatValue(settings[def.key]);

                range.addEventListener('input', () => updateSetting(def.key, range.value, def.type));
                number.addEventListener('change', () => updateSetting(def.key, number.value, def.type));

                grid.append(range, number);
                row.appendChild(grid);
                controlsByKey.set(def.key, { type: def.type, range, number });
            }

            groupEl.appendChild(row);
        }

        $particleControls.appendChild(groupEl);
    }
}

buildControls();

let pickerMap = null;
let pickerMarker = null;

function updatePickerMarker(lat, lng, zoom, moveView = true) {
    if (!pickerMap || !window.L) return;
    const point = normalizeLatLng(lat, lng);
    const safeZoom = clampZoom(zoom);
    const latLng = [point.lat, point.lng];

    if (!pickerMarker) {
        pickerMarker = window.L.marker(latLng).addTo(pickerMap);
    } else {
        pickerMarker.setLatLng(latLng);
    }

    if (moveView) pickerMap.setView(latLng, safeZoom, { animate: false });
}

function initPickerMap() {
    if (!$pickerMap || !window.L) {
        if ($pickerMap) $pickerMap.hidden = true;
        return;
    }

    const start = readLocationInputs();
    pickerMap = window.L.map($pickerMap, {
        minZoom: 10,
        maxZoom: 16,
        zoomControl: true,
        scrollWheelZoom: true,
        attributionControl: true,
    }).setView([start.lat, start.lng], start.zoom);

    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 16,
        attribution: '&copy; OpenStreetMap',
    }).addTo(pickerMap);

    updatePickerMarker(start.lat, start.lng, start.zoom, false);

    pickerMap.on('click', (event) => {
        const next = setLocationInputs(event.latlng.lat, event.latlng.lng, pickerMap.getZoom());
        updatePickerMarker(next.lat, next.lng, next.zoom, false);
        run(next.lat, next.lng, next.zoom);
    });

    pickerMap.on('zoomend', () => {
        $zoom.value = clampZoom(pickerMap.getZoom());
    });

    for (const input of [$lat, $lng, $zoom]) {
        input.addEventListener('change', () => {
            const current = readLocationInputs();
            const next = setLocationInputs(current.lat, current.lng, current.zoom);
            updatePickerMarker(next.lat, next.lng, next.zoom);
        });
    }

    setTimeout(() => pickerMap.invalidateSize(), 0);
}

initPickerMap();

const container = document.getElementById('container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(20 / 255, 5 / 255, 7 / 255);
applyFog();

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 2000);
const CAM_PITCH = 78;
camera.position.set(
    62 * Math.cos(CAM_PITCH * Math.PI / 180),
    62 * Math.sin(CAM_PITCH * Math.PI / 180),
    62 * Math.cos(CAM_PITCH * Math.PI / 180)
);

const renderer = new THREE.WebGLRenderer({ antialias: !isIOS, powerPreference: isIOS ? 'default' : 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(1);
container.appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (event) => event.preventDefault());

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.autoRotate = true;
controls.autoRotateSpeed = settings.autoRotateSpeed;
controls.enableZoom = false;
controls.enablePan = false;
controls.enableRotate = false;
controls.maxPolarAngle = Math.PI / 2.05;
controls.minPolarAngle = 0.1;

// ocean hexagons: GPU only. Ocean pixels are found by their display color, then each hex cell
// drifts brighter/darker on its own phase. CPU cost is one time uniform per frame.
// water group: tile colors that show as the Ocean color (and get the hexes): the exact colors below,
// plus blue-grey pixels on the water side of the water/road split (see blueGreyClass).
const OCEAN_TILE_COLORS = [
    [0x2c, 0x35, 0x3c],
    [0x2c, 0x35, 0x3d],
    [0x29, 0x31, 0x37],
    [0x25, 0x2c, 0x31],
    [0x1e, 0x23, 0x26],
];

// Water and the darker roads are one blue-grey family split by a single line: green-over-red as a
// share of brightness. Water samples sit at 0.146-0.172, road samples at 0.022-0.110, so the
// "Water/road split" slider (blueGreySplit, default 0.167, set by the user after trying 0.02, 0.115, 0.15 and 0.09).
// "Blue-grey min" (blueGreyMinBlue)
// is the blue lean (b-r)/br needed to be in the family at all, which keeps flat greys (#1c1c1c building) out.
const BLUE_GREY = { brightnessMin: 25, brightnessMax: 70, maxGreenShare: 0.25, maxBlueShare: 0.45 };

// 0 = not blue-grey, 1 = road side, 2 = water side
function blueGreyClass(r, g, b) {
    const br = (r + g + b) / 3;
    if (br < BLUE_GREY.brightnessMin || br > BLUE_GREY.brightnessMax) return 0;
    const green = (g - r) / br;
    const blue = (b - r) / br;
    if (green < 0 || green > BLUE_GREY.maxGreenShare || blue < settings.blueGreyMinBlue || blue > BLUE_GREY.maxBlueShare) return 0;
    return green >= settings.blueGreySplit ? 2 : 1;
}

function isWaterColor(r, g, b) {
    for (const w of OCEAN_TILE_COLORS) {
        if (r === w[0] && g === w[1] && b === w[2]) return true;
    }
    return blueGreyClass(r, g, b) === 2;
}
const hexUniforms = {
    uTime: { value: 0 },
    uHexOn: { value: 1 },
    uHexSize: { value: 1.2 },
    uHexAmount: { value: 0.02 },
    uHexSpeed: { value: 0.8 },
    uWaveLength: { value: 12 },
    uHexJitter: { value: 0.15 },
    uShineAmount: { value: 0.08 },
    uShineSharpness: { value: 8 },
    uWaveSmoothing: { value: 0.5 },
    uOceanColor: { value: new THREE.Vector3() },
    // background triangles (static): found by the background group's display color
    uTriOn: { value: 1 },
    uTriSize: { value: 1.5 },
    uTriAmount: { value: 0.08 },
    uTriEdge: { value: 0.04 },
    uTriEdgeAmount: { value: 0.04 },
    uBgColor: { value: new THREE.Vector3() },
};

function syncHexUniforms() {
    hexUniforms.uHexOn.value = settings.oceanHexes ? 1 : 0;
    hexUniforms.uHexSize.value = settings.hexSize;
    hexUniforms.uHexAmount.value = settings.hexAmount;
    hexUniforms.uHexSpeed.value = settings.hexSpeed;
    hexUniforms.uWaveLength.value = settings.waveLength;
    hexUniforms.uHexJitter.value = settings.hexJitter;
    hexUniforms.uShineAmount.value = settings.shineAmount;
    hexUniforms.uShineSharpness.value = settings.shineSharpness;
    hexUniforms.uWaveSmoothing.value = settings.waveSmoothing;
    hexUniforms.uTriOn.value = settings.bgTriangles ? 1 : 0;
    hexUniforms.uTriSize.value = settings.triSize;
    hexUniforms.uTriAmount.value = settings.triAmount;
    hexUniforms.uTriEdge.value = settings.triEdge;
    hexUniforms.uTriEdgeAmount.value = settings.triEdgeAmount;
}

// cotton-candy clouds: the cloud pattern is baked ONCE at startup into a small tileable texture
// (two soft fbm channels, one GPU pass). Per frame the cloud layer only reads that texture: two
// drifting layers combined + a steep-ish threshold for puffy edges, one extra read toward the sun
// for pastel lighting, and one read on the map for shadows. No per-frame noise math at all.
const CLOUD_TEX_SIZE = 512;
const SUNRISE_SHADOW_LENGTH = 1.6; // shadow offset per unit of cloud height (sun low in the east)
const cloudUniforms = {
    uCloudTex: { value: null },
    uCloudScale: { value: 60 },
    uCloudCoverage: { value: 0.55 },
    uCloudSoftness: { value: 0.18 },
    uCloudOffset: { value: new THREE.Vector2() },
    uCloudOn: { value: 1 },
    uCloudOpacity: { value: 0.9 },
    uCloudShadow: { value: 0.3 },
    uCloudShadowOffset: { value: new THREE.Vector2() },
    uCloudLight: { value: new THREE.Vector3(1, 0.84, 0.92) },
    uCloudShade: { value: new THREE.Vector3(0.71, 0.74, 1) },
};
const CLOUD_GLSL = `
uniform sampler2D uCloudTex;
uniform float uCloudScale, uCloudCoverage, uCloudSoftness, uCloudOn, uCloudOpacity, uCloudShadow;
uniform vec2 uCloudOffset, uCloudShadowOffset;
uniform vec3 uCloudLight, uCloudShade;
float cloudDensity(vec2 p) {
    // two layers at different scales/speeds so the repeat never lines up and shapes keep morphing
    float a = texture2D(uCloudTex, (p - uCloudOffset) / uCloudScale).r;
    float b = texture2D(uCloudTex, (p - uCloudOffset * 1.6) / (uCloudScale * 0.55) + 0.37).g;
    return smoothstep(uCloudCoverage, uCloudCoverage + uCloudSoftness, a * 0.7 + b * 0.3);
}`;

// one-time bake: tileable value-noise fbm (integer frequencies wrap exactly), soft and rounded
const cloudBakeMaterial = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
float hashP(vec2 p, float period, float seed) {
    p = mod(p, period);
    return fract(sin(dot(p, vec2(127.1, 311.7)) + seed) * 43758.5453);
}
float valueNoise(vec2 p, float period, float seed) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hashP(i, period, seed);
    float b = hashP(i + vec2(1.0, 0.0), period, seed);
    float c = hashP(i + vec2(0.0, 1.0), period, seed);
    float d = hashP(i + vec2(1.0, 1.0), period, seed);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 uv, float seed) {
    float sum = 0.0, amp = 0.5, norm = 0.0, freq = 4.0;
    for (int o = 0; o < 5; o++) {
        sum += amp * valueNoise(uv * freq, freq, seed);
        norm += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return sum / norm;
}
void main() {
    vec2 uv = gl_FragCoord.xy / ${CLOUD_TEX_SIZE}.0;
    gl_FragColor = vec4(fbm(uv, 0.0), fbm(uv, 17.3), 0.0, 1.0);
}`,
    depthTest: false,
    depthWrite: false,
});
const cloudTarget = new THREE.WebGLRenderTarget(CLOUD_TEX_SIZE, CLOUD_TEX_SIZE, { depthBuffer: false, stencilBuffer: false });
cloudTarget.texture.wrapS = THREE.RepeatWrapping;
cloudTarget.texture.wrapT = THREE.RepeatWrapping;
cloudTarget.texture.generateMipmaps = true;
cloudTarget.texture.minFilter = THREE.LinearMipmapLinearFilter;
cloudUniforms.uCloudTex.value = cloudTarget.texture;

function addOceanHexes(material) {
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, hexUniforms, cloudUniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vHexPos;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHexPos = (modelMatrix * vec4(position, 1.0)).xz;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec2 vHexPos;
uniform float uTime, uHexOn, uHexSize, uHexAmount, uHexSpeed, uWaveLength, uHexJitter, uShineAmount, uShineSharpness, uWaveSmoothing;
uniform float uTriOn, uTriSize, uTriAmount, uTriEdge, uTriEdgeAmount;
uniform vec3 uOceanColor, uBgColor;
vec2 hexCenter(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
    vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
    return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? c.xy * s : (c.zw + 0.5) * s;
}
// sin-free hash (Hoskins hash12). The old fract(sin(dot(p, big)) * 43758.5453) fed sin() arguments
// around 20000; mobile GPUs evaluate that with too little precision, so some hexes got broken jitter
// values and the wave stuttered on them. Inputs here are small integer cell ids.
float hexHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
${CLOUD_GLSL}`)
            .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
vec3 baseColor = diffuseColor.rgb;
if (uHexOn > 0.5) {
    float ocean = 1.0 - smoothstep(0.01, 0.03, distance(baseColor, uOceanColor));
    if (ocean > 0.0) {
        // each hex reads a sine wave travelling along +x; jitter adds a bit of per-hex noise.
        // smoothing samples partway toward the pixel so the peak glides instead of hopping hex to hex
        vec2 center = hexCenter(vHexPos / uHexSize) * uHexSize;
        // integer cell id: hex centers sit on a (0.5, 0.866) * size half-grid
        vec2 cellId = floor(center / (uHexSize * vec2(0.5, 0.8660254)) + 0.5);
        float jitter = (hexHash(cellId) - 0.5) * uHexJitter * 6.2831853;
        float x = mix(center.x, vHexPos.x, uWaveSmoothing);
        float wave = sin(x * 6.2831853 / uWaveLength - uTime * uHexSpeed + jitter);
        float shine = pow(max(wave, 0.0), uShineSharpness) * uShineAmount;
        diffuseColor.rgb = max(diffuseColor.rgb + ocean * (wave * uHexAmount * vec3(0.4, 0.6, 1.0) + shine * vec3(0.7, 0.85, 1.0)), 0.0);
    }
}
if (uTriOn > 0.5) {
    float bg = 1.0 - smoothstep(0.01, 0.03, distance(baseColor, uBgColor));
    if (bg > 0.0) {
        // equilateral triangle grid: skew into a lattice of unit rhombi, each split into two triangles
        vec2 q = vHexPos / uTriSize;
        q = vec2(q.x - q.y * 0.57735027, q.y * 1.15470054);
        vec2 cell = floor(q);
        vec2 f = fract(q);
        float upper = step(1.0, f.x + f.y);
        // lighten only: on a black background anything darker clamps to black and the triangles merge
        float shade = hexHash(cell + upper * 0.5 + 17.0) * uTriAmount;
        // barycentric coords are proportional to the distance from each edge
        vec3 bary = upper > 0.5 ? vec3(1.0 - f.x, 1.0 - f.y, f.x + f.y - 1.0) : vec3(f.x, f.y, 1.0 - f.x - f.y);
        float edge = 1.0 - smoothstep(0.0, uTriEdge, min(bary.x, min(bary.y, bary.z)));
        diffuseColor.rgb = max(diffuseColor.rgb + bg * (shade + edge * uTriEdgeAmount), 0.0);
    }
}
if (uCloudOn > 0.5 && uCloudShadow > 0.0) {
    diffuseColor.rgb *= 1.0 - uCloudShadow * cloudDensity(vHexPos + uCloudShadowOffset);
}
#endif`);
    };
    material.customProgramCacheKey = () => 'map-fx';
}

const mapMat = new THREE.MeshBasicMaterial({ color: 0x080810 });
addOceanHexes(mapMat);
const mapPlane = new THREE.Mesh(new THREE.PlaneGeometry(VISUAL_GROUND_SIZE, VISUAL_GROUND_SIZE), mapMat);
mapPlane.rotation.x = -Math.PI / 2;
mapPlane.position.y = -0.01;
// The two map planes are 0.01 apart. Phones' low depth precision can't tell them apart at the
// camera distance, so they z-fought and the water flickered where the two textures differ.
// Layer them by draw order instead: no depth test/write, outer first, inner always on top.
// Everything else in the scene sits above the map, so nothing needs the map's depth.
mapMat.depthTest = false;
mapMat.depthWrite = false;
mapPlane.renderOrder = -2;
scene.add(mapPlane);

const innerMapMat = new THREE.MeshBasicMaterial({ color: 0x080810 });
addOceanHexes(innerMapMat);
syncHexUniforms();
const innerMapPlane = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), innerMapMat);
innerMapPlane.rotation.x = -Math.PI / 2;
innerMapPlane.position.y = 0.0;
innerMapMat.depthTest = false;
innerMapMat.depthWrite = false;
innerMapPlane.renderOrder = -1;
scene.add(innerMapPlane);

// cloud layer: one transparent plane at cloud height (parallax as the camera orbits).
// Opaque map/particles draw first, clouds blend on top. Colors are written as display colors.
const cloudMaterial = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: `
varying vec2 vCloudPos;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vCloudPos = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: `
varying vec2 vCloudPos;
${CLOUD_GLSL}
void main() {
    float density = cloudDensity(vCloudPos);
    if (density <= 0.002) discard;
    // pastel lighting: compare with the density a little toward the sun (east, +x: sunrise). Where the
    // sunward side is thinner this pixel faces the sun -> pink; deeper in -> lavender-blue.
    float towardSun = cloudDensity(vCloudPos + vec2(1.0, 0.0) * uCloudScale * 0.05);
    float light = clamp(0.55 + (density - towardSun) * 2.5, 0.0, 1.0);
    vec3 color = mix(uCloudShade, uCloudLight, light);
    color = mix(color, vec3(1.0), smoothstep(0.6, 1.0, density) * 0.45);
    gl_FragColor = vec4(color, density * uCloudOpacity);
}`,
    transparent: true,
    depthWrite: false,
});
const cloudPlane = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), cloudMaterial);
cloudPlane.rotation.x = -Math.PI / 2;
cloudPlane.frustumCulled = false;
scene.add(cloudPlane);

function bakeCloudTexture() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cloudBakeMaterial);
    quad.frustumCulled = false;
    const bakeScene = new THREE.Scene();
    bakeScene.add(quad);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(cloudTarget);
    renderer.render(bakeScene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    renderer.setRenderTarget(previous);
    quad.geometry.dispose();
}

function syncClouds() {
    const on = settings.cloudsOn;
    const u = cloudUniforms;
    cloudPlane.visible = on;
    cloudPlane.position.y = settings.cloudHeight;
    u.uCloudOn.value = on ? 1 : 0;
    u.uCloudScale.value = settings.cloudSize;
    u.uCloudCoverage.value = 1 - settings.cloudCoverage;
    u.uCloudSoftness.value = settings.cloudSoftness;
    u.uCloudOpacity.value = settings.cloudOpacity;
    u.uCloudShadow.value = settings.cloudShadow;
    // sunrise: the sun is low in the east (+x), so shadows fall west of the clouds. The map samples the
    // cloud at p + offset, so a +x offset puts the shadow on the west side. A low sun casts long
    // shadows: length = height / tan(elevation), ~1.6x height for a sun ~32 degrees up.
    u.uCloudShadowOffset.value.set(SUNRISE_SHADOW_LENGTH * settings.cloudHeight, 0);
    const light = hexToRgb(settings.cloudLightColor);
    const shade = hexToRgb(settings.cloudShadeColor);
    u.uCloudLight.value.set(light[0] / 255, light[1] / 255, light[2] / 255);
    u.uCloudShade.value.set(shade[0] / 255, shade[1] / 255, shade[2] / 255);
}

// wind along +x with a little +z; the offset accumulates so changing speed never jumps
function updateClouds(dtSeconds) {
    if (!settings.cloudsOn) return;
    const step = settings.cloudSpeed * dtSeconds;
    cloudUniforms.uCloudOffset.value.x += step;
    cloudUniforms.uCloudOffset.value.y += step * 0.25;
}
bakeCloudTexture();
syncClouds();

// sunrise grade: one full-screen quad drawn last, blended over everything (map, particles, clouds).
// Golden at the top of the screen (the far/horizon side), pink toward the bottom, plus a soft sun glow.
// A handful of ALU ops per pixel; no extra render pass or texture. Colors are display colors.
const sunriseUniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSunriseTop: { value: new THREE.Vector3() },
    uSunriseBottom: { value: new THREE.Vector3() },
    uSunriseStrength: { value: 0.22 },
    uSunGlow: { value: 0.45 },
    // where the sun (east) is on screen: unit direction from the screen center (GL y up), and how much
    // the camera faces it (0 = sun behind the camera, 1 = looking straight toward the sunrise)
    uSunScreenDir: { value: new THREE.Vector2(1, 0) },
    uSunFacing: { value: 1 },
};
const sunriseOverlay = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: sunriseUniforms,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
uniform vec2 uResolution;
uniform vec3 uSunriseTop, uSunriseBottom;
uniform float uSunriseStrength, uSunGlow;
uniform vec2 uSunScreenDir;
uniform float uSunFacing;
void main() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    float aspect = uResolution.x / uResolution.y;
    // aspect-corrected coords centered on the screen; the screen's half-diagonal is the edge distance
    vec2 c = (uv - 0.5) * vec2(aspect, 1.0);
    float halfDiag = 0.5 * length(vec2(aspect, 1.0));
    // gradient runs from the side away from the sun (pink) to the sun side (golden)
    float t = clamp(dot(c, uSunScreenDir) / halfDiag * 0.5 + 0.5, 0.0, 1.0);
    vec3 color = mix(uSunriseBottom, uSunriseTop, smoothstep(0.0, 1.0, t));
    float alpha = uSunriseStrength * mix(0.7, 1.0, t);
    // glare just past the screen edge in the sun's direction, fading when the sun is behind the camera
    vec2 toSun = c - uSunScreenDir * (halfDiag + 0.05);
    float glow = exp(-dot(toSun, toSun) * 5.0) * uSunGlow * uSunFacing;
    color = mix(color, vec3(1.0, 0.93, 0.72), clamp(glow, 0.0, 1.0));
    gl_FragColor = vec4(color, clamp(alpha + glow * 0.6, 0.0, 1.0));
}`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
}));
sunriseOverlay.frustumCulled = false;
sunriseOverlay.renderOrder = 1000;
scene.add(sunriseOverlay);

function syncSunrise() {
    sunriseOverlay.visible = settings.sunriseOn;
    const top = hexToRgb(settings.sunriseTopColor);
    const bottom = hexToRgb(settings.sunriseBottomColor);
    sunriseUniforms.uSunriseTop.value.set(top[0] / 255, top[1] / 255, top[2] / 255);
    sunriseUniforms.uSunriseBottom.value.set(bottom[0] / 255, bottom[1] / 255, bottom[2] / 255);
    sunriseUniforms.uSunriseStrength.value = settings.sunriseStrength;
    sunriseUniforms.uSunGlow.value = settings.sunGlow;
    renderer.getDrawingBufferSize(sunriseUniforms.uResolution.value);
}
syncSunrise();

const trailGroup = new THREE.Group();
scene.add(trailGroup);

let activeTex = null;
let activeInnerTex = null;
let activeMaskCtx = null;
let requestSerial = 0;
let running = false;
let frame = 0;
let pixelData = null;
let roadMask = null;
let rawRoadMask = null;
let waterMask = null; // 1 = water pixel (raw tile colors); particles die on it
// road mask size in px (square). Set from the mask canvas in processRoadMask: the full-res near area
// on PC (e.g. 13x13 tiles = 3328px), the 4x4 inner area (CANVAS_PX) on mobile.
let maskPx = CANVAS_PX;
// road pixels are stored as flat indices (py * maskPx + px) in typed arrays: millions of pixels on PC
let nearCenterPixels = new Int32Array(0);
let centerRoadPx = maskPx >> 1;
let centerRoadPy = maskPx >> 1;
let knownRoadPixels = new Int32Array(0);
let roadNeighborCount = 0;
let _bestX = 0;
let _bestY = 0;
let rebuildTimer = null;
let autoLoadTimer = null;
let pendingMaskRebuild = false;
let mapLoadInProgress = false;
let lastRoadData = null;

const roadNeighborBuffer = new Int32Array(16);
const scenePoint = { x: 0, z: 0 };

let headMesh = null;
let headPos = null;
let trailMesh = null;
let trailPos = [];
// targets hold the latest simulated positions; headPos/trailFlat hold what is drawn (interpolated)
let trailFlat = null;
let prevHead = null;
let tgtHead = null;
let prevTrail = null;
let tgtTrail = null;
let particles = [];
let spawnPoints = [];
let roadDebugMesh = null;

// display post processing, in tile colors: color groups (background, building), then ocean, then detected roads.
// a color group shows every listed tile color in one display color
const COLOR_GROUP_DEFAULTS = Object.freeze({
    background: { members: ['#0e0e0e', '#0a0a0a'], to: '#071f05' },
    building: { members: ['#1c1c1c'], to: '#071f05' },
});
const colorGroups = {
    background: { members: [], to: [0, 0, 0] },
    building: { members: [], to: [0, 0, 0] },
};
const colorGroupList = Object.values(colorGroups);
// road group: every pixel road detection finds (isRoadColor) is shown in this color
const DEFAULT_ROAD_COLOR = '#484141';
let roadRgb = hexToRgb(DEFAULT_ROAD_COLOR);
let oceanRgb = hexToRgb(DEFAULT_SETTINGS.oceanColor);

function hexToRgb(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// returns the display color for a tile color (out is reused). CPU mirror of RECOLOR_FRAGMENT below,
// used only for single colors (sampler "on screen" estimate, ocean uniform); keep the two in sync.
const _displayOut = [0, 0, 0];
function displayColor(r, g, b) {
    let c = null;
    groups: for (const group of colorGroupList) {
        for (const m of group.members) {
            if (r === m[0] && g === m[1] && b === m[2]) {
                c = group.to;
                break groups;
            }
        }
    }
    if (!c && isWaterColor(r, g, b)) c = oceanRgb;
    if (!c && isRoadColor(r, g, b)) c = roadRgb;
    if (!c && settings.unmatchedToBackground) c = colorGroups.background.to;
    if (c) {
        _displayOut[0] = c[0];
        _displayOut[1] = c[1];
        _displayOut[2] = c[2];
    } else {
        _displayOut[0] = r;
        _displayOut[1] = g;
        _displayOut[2] = b;
    }
    return _displayOut;
}

// GPU recolor: the raw tiles are uploaded once; a single full-texture shader pass writes the recolored
// map into a render target. It runs on map load and on color/threshold changes only, never per frame,
// so the CPU never touches every pixel. Per frame the map materials just sample the render target.
const MAX_GROUP_COLORS = 16;
const vec3List = () => Array.from({ length: MAX_GROUP_COLORS }, () => new THREE.Vector3());
const recolorUniforms = {
    uRaw: { value: null },
    uBgMembers: { value: vec3List() }, uBgCount: { value: 0 }, uBgTo: { value: new THREE.Vector3() },
    uBldMembers: { value: vec3List() }, uBldCount: { value: 0 }, uBldTo: { value: new THREE.Vector3() },
    uWaterExact: { value: vec3List() }, uWaterExactCount: { value: 0 }, uOceanTo: { value: new THREE.Vector3() },
    uBlueGreyBr: { value: new THREE.Vector2() }, uBlueGreyMaxShares: { value: new THREE.Vector2() },
    uBlueGreyMinBlue: { value: 0 }, uBlueGreySplit: { value: 0 },
    uRoadExtra: { value: vec3List() }, uRoadExtraCount: { value: 0 }, uRoadTo: { value: new THREE.Vector3() },
    uRoadBr: { value: new THREE.Vector2() }, uRoadTint: { value: new THREE.Vector2() },
    uUnmatchedToBg: { value: 1 },
    uCoast: { value: 1 },
    uClass: { value: null },
    uErode: { value: null },
    uDespeckle: { value: 1 },
};

// The recolor is two small passes (a single pass that classified up to 48 neighbours per pixel
// unrolled into a huge shader that took ~260 ms to compile on first load):
//   1. classify: label every raw pixel once into a one-channel texture (the stale lookup table)
//   2. recolor: coast cleanup reads neighbour LABELS from that texture (one cheap fetch each), then colors
// Same order as displayColor(): background group, building group, water, road. Colors are 0-255.
const CLASSIFY_FRAGMENT = `
uniform sampler2D uRaw;
uniform vec3 uBgMembers[${MAX_GROUP_COLORS}], uBldMembers[${MAX_GROUP_COLORS}];
uniform vec3 uWaterExact[${MAX_GROUP_COLORS}], uRoadExtra[${MAX_GROUP_COLORS}];
uniform int uBgCount, uBldCount, uWaterExactCount, uRoadExtraCount;
uniform vec2 uRoadBr, uRoadTint, uBlueGreyBr, uBlueGreyMaxShares;
uniform float uBlueGreyMinBlue, uBlueGreySplit;

bool inList(vec3 c, vec3 list[${MAX_GROUP_COLORS}], int count) {
    for (int i = 0; i < ${MAX_GROUP_COLORS}; i++) {
        if (i >= count) break;
        if (all(lessThan(abs(c - list[i]), vec3(0.5)))) return true;
    }
    return false;
}
bool inRange(float v, vec2 r) { return v >= r.x && v <= r.y; }
// mirror of blueGreyClass(): 0 = not blue-grey, 1 = road side, 2 = water side
int blueGreyClass(vec3 c, float br) {
    if (!inRange(br, uBlueGreyBr)) return 0;
    float green = (c.g - c.r) / br;
    float blue = (c.b - c.r) / br;
    if (green < 0.0 || green > uBlueGreyMaxShares.x || blue < uBlueGreyMinBlue || blue > uBlueGreyMaxShares.y) return 0;
    return green >= uBlueGreySplit ? 2 : 1;
}
// 0 none, 1 background group, 2 building group, 3 water, 4 road
int classify(vec3 c) {
    float br = (c.r + c.g + c.b) / 3.0;
    int blueGrey = blueGreyClass(c, br);
    if (inList(c, uBgMembers, uBgCount)) return 1;
    if (inList(c, uBldMembers, uBldCount)) return 2;
    if (inList(c, uWaterExact, uWaterExactCount) || blueGrey == 2) return 3;
    if (inList(c, uRoadExtra, uRoadExtraCount) || (inRange(br, uRoadBr) && inRange(c.b - c.r, uRoadTint)) || blueGrey == 1) return 4;
    return 0;
}

void main() {
    // raw textures are uploaded unflipped (flipY = false avoids a CPU-side flip of the whole image
    // during upload), so flip rows here; the label texture ends up in normal texture orientation
    ivec2 rawSize = textureSize(uRaw, 0);
    ivec2 xy = ivec2(gl_FragCoord.xy);
    vec3 c = floor(texelFetch(uRaw, ivec2(xy.x, rawSize.y - 1 - xy.y), 0).rgb * 255.0 + 0.5);
    gl_FragColor = vec4(float(classify(c)) / 255.0, 0.0, 0.0, 1.0);
}`;

const RECOLOR_FRAGMENT = `
uniform sampler2D uRaw, uClass;
uniform vec3 uBgTo, uBldTo, uOceanTo, uRoadTo;
uniform float uUnmatchedToBg;
uniform int uCoast;

int labelAt(ivec2 xy, ivec2 size) {
    xy = clamp(xy, ivec2(0), size - 1);
    return int(texelFetch(uClass, xy, 0).r * 255.0 + 0.5);
}

void main() {
    ivec2 size = textureSize(uClass, 0);
    ivec2 xy = ivec2(gl_FragCoord.xy);
    int cls = labelAt(xy, size);

    // coast cleanup: a road pixel with ORIGINAL water within uCoast px becomes water. Neighbour labels
    // come from the classify pass (the stale lookup), never from this pass's output, so converted
    // road can't spread water further into the road network.
    if (cls == 4 && uCoast > 0) {
        bool nearWater = false;
        for (int dy = -3; dy <= 3; dy++) {
            for (int dx = -3; dx <= 3; dx++) {
                if (abs(dx) > uCoast || abs(dy) > uCoast) continue;
                if (labelAt(xy + ivec2(dx, dy), size) == 3) nearWater = true;
            }
        }
        if (nearWater) cls = 3;
    }

    vec4 texel = texelFetch(uRaw, ivec2(xy.x, size.y - 1 - xy.y), 0);
    vec3 outColor = floor(texel.rgb * 255.0 + 0.5);
    if (cls == 1) outColor = uBgTo;
    else if (cls == 2) outColor = uBldTo;
    else if (cls == 3) outColor = uOceanTo;
    else if (cls == 4) outColor = uRoadTo;
    else if (uUnmatchedToBg > 0.5) outColor = uBgTo;
    gl_FragColor = vec4(outColor / 255.0, texel.a);
}`;

// water despeckle = morphological opening on the water labels (display only), radius uDespeckle:
//   erode:      1 where the whole (2r+1)^2 neighbourhood is water
//   despeckle:  water survives only if an eroded pixel is within r (i.e. it belongs to a solid
//               (2r+1)^2 block); otherwise it's a speck -> road if road touches it, else background.
// Both read the stale labels from the classify pass, never their own output.
const LABEL_GLSL = `
uniform sampler2D uClass;
uniform int uDespeckle;
int labelAt(ivec2 xy, ivec2 size) {
    xy = clamp(xy, ivec2(0), size - 1);
    return int(texelFetch(uClass, xy, 0).r * 255.0 + 0.5);
}`;
const ERODE_FRAGMENT = `
${LABEL_GLSL}
void main() {
    ivec2 size = textureSize(uClass, 0);
    ivec2 xy = ivec2(gl_FragCoord.xy);
    bool solid = true;
    for (int dy = -2; dy <= 2; dy++) {
        for (int dx = -2; dx <= 2; dx++) {
            if (abs(dx) > uDespeckle || abs(dy) > uDespeckle) continue;
            if (labelAt(xy + ivec2(dx, dy), size) != 3) solid = false;
        }
    }
    gl_FragColor = vec4(solid ? 1.0 : 0.0, 0.0, 0.0, 1.0);
}`;
const DESPECKLE_FRAGMENT = `
${LABEL_GLSL}
uniform sampler2D uErode;
void main() {
    ivec2 size = textureSize(uClass, 0);
    ivec2 xy = ivec2(gl_FragCoord.xy);
    int cls = labelAt(xy, size);
    if (cls == 3) {
        bool keep = false;
        for (int dy = -2; dy <= 2; dy++) {
            for (int dx = -2; dx <= 2; dx++) {
                if (abs(dx) > uDespeckle || abs(dy) > uDespeckle) continue;
                if (texelFetch(uErode, clamp(xy + ivec2(dx, dy), ivec2(0), size - 1), 0).r > 0.5) keep = true;
            }
        }
        if (!keep) {
            bool touchesRoad = false;
            for (int dy = -3; dy <= 3; dy++) {
                for (int dx = -3; dx <= 3; dx++) {
                    if (abs(dx) > uDespeckle + 1 || abs(dy) > uDespeckle + 1) continue;
                    if (labelAt(xy + ivec2(dx, dy), size) == 4) touchesRoad = true;
                }
            }
            cls = touchesRoad ? 4 : 1;
        }
    }
    gl_FragColor = vec4(float(cls) / 255.0, 0.0, 0.0, 1.0);
}`;

const recolorScene = new THREE.Scene();
const recolorCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const passVertex = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const classifyMaterial = new THREE.ShaderMaterial({
    uniforms: recolorUniforms, vertexShader: passVertex, fragmentShader: CLASSIFY_FRAGMENT, depthTest: false, depthWrite: false,
});
const recolorMaterial = new THREE.ShaderMaterial({
    uniforms: recolorUniforms, vertexShader: passVertex, fragmentShader: RECOLOR_FRAGMENT, depthTest: false, depthWrite: false,
});
const erodeMaterial = new THREE.ShaderMaterial({
    uniforms: recolorUniforms, vertexShader: passVertex, fragmentShader: ERODE_FRAGMENT, depthTest: false, depthWrite: false,
});
const despeckleMaterial = new THREE.ShaderMaterial({
    uniforms: recolorUniforms, vertexShader: passVertex, fragmentShader: DESPECKLE_FRAGMENT, depthTest: false, depthWrite: false,
});
const recolorQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), recolorMaterial);
recolorQuad.frustumCulled = false;
recolorScene.add(recolorQuad);

function setVec3List(uniform, countUniform, colors) {
    if (colors.length > MAX_GROUP_COLORS) console.warn(`Only the first ${MAX_GROUP_COLORS} colors of a group are used on the GPU.`);
    const n = Math.min(colors.length, MAX_GROUP_COLORS);
    for (let i = 0; i < n; i++) uniform.value[i].set(colors[i][0], colors[i][1], colors[i][2]);
    countUniform.value = n;
}

function syncRecolorUniforms() {
    const u = recolorUniforms;
    setVec3List(u.uBgMembers, u.uBgCount, colorGroups.background.members);
    u.uBgTo.value.set(...colorGroups.background.to);
    setVec3List(u.uBldMembers, u.uBldCount, colorGroups.building.members);
    u.uBldTo.value.set(...colorGroups.building.to);
    setVec3List(u.uWaterExact, u.uWaterExactCount, OCEAN_TILE_COLORS);
    u.uOceanTo.value.set(...oceanRgb);
    u.uBlueGreyBr.value.set(BLUE_GREY.brightnessMin, BLUE_GREY.brightnessMax);
    u.uBlueGreyMaxShares.value.set(BLUE_GREY.maxGreenShare, BLUE_GREY.maxBlueShare);
    u.uBlueGreyMinBlue.value = settings.blueGreyMinBlue;
    u.uBlueGreySplit.value = settings.blueGreySplit;
    u.uUnmatchedToBg.value = settings.unmatchedToBackground ? 1 : 0;
    u.uCoast.value = settings.coastCleanup;
    u.uDespeckle.value = settings.waterDespeckle;
    setVec3List(u.uRoadExtra, u.uRoadExtraCount, EXTRA_ROAD_COLORS);
    u.uRoadTo.value.set(...roadRgb);
    u.uRoadBr.value.set(
        Math.min(settings.roadBrightnessMin, settings.roadBrightnessMax),
        Math.max(settings.roadBrightnessMin, settings.roadBrightnessMax));
    u.uRoadTint.value.set(
        Math.min(settings.roadBlueTintMin, settings.roadBlueTintMax),
        Math.max(settings.roadBlueTintMin, settings.roadBlueTintMax));
}

// temporary one-channel target for labels/masks (freed right after each recolor; ~11 MB at 3328px)
function makeLabelTarget(width, height) {
    return new THREE.WebGLRenderTarget(width, height, {
        format: THREE.RedFormat,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
    });
}

function runPass(material, target) {
    recolorQuad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(recolorScene, recolorCamera);
}

function renderRecolor(rawTexture, target) {
    const previous = renderer.getRenderTarget();
    const u = recolorUniforms;
    const temps = [];
    // pass 1: classify raw colors into labels (the stale lookup table)
    const labels = makeLabelTarget(target.width, target.height);
    temps.push(labels);
    u.uRaw.value = rawTexture;
    runPass(classifyMaterial, labels);
    let finalLabels = labels;
    // passes 2-3: water despeckle (morphological opening), display only
    if (settings.waterDespeckle > 0) {
        const eroded = makeLabelTarget(target.width, target.height);
        const cleaned = makeLabelTarget(target.width, target.height);
        temps.push(eroded, cleaned);
        u.uClass.value = labels.texture;
        runPass(erodeMaterial, eroded);
        u.uErode.value = eroded.texture;
        runPass(despeckleMaterial, cleaned);
        finalLabels = cleaned;
    }
    // last pass: coast cleanup on the (despeckled) labels + final colors
    u.uClass.value = finalLabels.texture;
    runPass(recolorMaterial, target);
    renderer.setRenderTarget(previous);
    u.uClass.value = null;
    u.uErode.value = null;
    for (const t of temps) t.dispose();
}

function makeRawTexture(canvas) {
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.NearestFilter;
    texture.magFilter = THREE.NearestFilter;
    return texture;
}

// mipmaps + capped anisotropy: distant/angled map areas pick a pre-shrunk level instead of shimmering,
// which also hides the near/outer resolution boundary. Mipmaps are rebuilt only when the recolor pass runs.
const MAX_ANISOTROPY = 4;

function makeDisplayTarget(canvas) {
    const target = new THREE.WebGLRenderTarget(canvas.width, canvas.height, { depthBuffer: false, stencilBuffer: false });
    target.texture.generateMipmaps = true;
    target.texture.minFilter = THREE.LinearMipmapLinearFilter;
    target.texture.magFilter = THREE.LinearFilter;
    target.texture.anisotropy = Math.min(MAX_ANISOTROPY, renderer.capabilities.getMaxAnisotropy());
    return target;
}

// the road mask is read from the original inner canvas; these GPU textures are display only
let mapSourceCanvases = null;
let outerTarget = null;
let innerTarget = null;

// innerCanvas here is the near display canvas (full-res area); the road mask has its own canvas
function applyMapTexture(outerCanvas, innerCanvas, innerSize) {
    mapSourceCanvases = { outerCanvas, innerCanvas };
    if (innerMapPlane.geometry.parameters.width !== innerSize) {
        innerMapPlane.geometry.dispose();
        innerMapPlane.geometry = new THREE.PlaneGeometry(innerSize, innerSize);
    }
    if (activeTex) activeTex.dispose();
    if (activeInnerTex) activeInnerTex.dispose();
    if (outerTarget) outerTarget.dispose();
    if (innerTarget) innerTarget.dispose();
    activeTex = makeRawTexture(outerCanvas);
    activeInnerTex = makeRawTexture(innerCanvas);
    outerTarget = makeDisplayTarget(outerCanvas);
    innerTarget = makeDisplayTarget(innerCanvas);
    mapMat.map = outerTarget.texture;
    mapMat.color.set(0xffffff);
    mapMat.needsUpdate = true;
    innerMapMat.map = innerTarget.texture;
    innerMapMat.color.set(0xffffff);
    innerMapMat.needsUpdate = true;
    recolorMap();
}

// re-runs the GPU recolor pass with the current groups/colors/thresholds (cheap: two draw calls)
function recolorMap() {
    if (!outerTarget) return;
    syncRecolorUniforms();
    renderRecolor(activeTex, outerTarget);
    renderRecolor(activeInnerTex, innerTarget);
    const ocean = displayColor(...OCEAN_TILE_COLORS[0]);
    hexUniforms.uOceanColor.value.set(ocean[0] / 255, ocean[1] / 255, ocean[2] / 255);
    const bg = colorGroups.background.to;
    hexUniforms.uBgColor.value.set(bg[0] / 255, bg[1] / 255, bg[2] / 255);
}

function latLngToTile(lat, lng, zoom) {
    const n = Math.pow(2, zoom);
    const latRad = lat * Math.PI / 180;
    return {
        x: Math.floor((lng + 180) / 360 * n),
        y: Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n),
    };
}

// full-res "near" area: sized so the orbiting camera never sees past it on the current screen shape.
// The camera orbits the center at a fixed distance and pitch, so the farthest visible ground point
// depends only on the aspect ratio (16:9 -> about 6 tiles -> 13x13 grid). Beyond it the low-res outer
// texture takes over. Mobile keeps the old 4x4 inner area to save memory.
function nearGridTiles() {
    if (isMobile) return null;
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfH = halfV * camera.aspect;
    const forward = new THREE.Vector3().copy(camera.position).negate().normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward);
    const ray = new THREE.Vector3();
    let farthest = 0;
    for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
            ray.copy(forward)
                .addScaledVector(right, (i / 10 - 1) * halfH)
                .addScaledVector(up, (j / 10 - 1) * halfV);
            if (ray.y >= 0) return VISUAL_TILE_GRID;
            const t = -camera.position.y / ray.y;
            farthest = Math.max(farthest, Math.hypot(camera.position.x + ray.x * t, camera.position.z + ray.z * t));
        }
    }
    const tileUnits = TILE_SIZE * SCENE_SCALE;
    const tiles = 2 * Math.ceil(farthest / tileUnits - 0.5) + 1;
    const maxByTexture = Math.floor(renderer.capabilities.maxTextureSize / TILE_SIZE);
    return Math.min(tiles, VISUAL_TILE_GRID, maxByTexture - (1 - maxByTexture % 2));
}

async function fetchTiles(lat, lng, zoom) {
    const center = latLngToTile(lat, lng, zoom);
    const vhalf = Math.floor(VISUAL_TILE_GRID / 2);
    const INNER_HALF = 2;

    const load = (tx, ty) => new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve({ img, tx, ty });
        img.onerror = reject;
        img.src = `https://${'abcd'[Math.floor(Math.random() * 4)]}.basemaps.cartocdn.com/dark_nolabels/${zoom}/${tx}/${ty}.png?key=${encodeURIComponent(CARTO_KEY)}`;
    });

    const tiles = [];
    for (let dy = -vhalf; dy <= vhalf; dy++) {
        for (let dx = -vhalf; dx <= vhalf; dx++) {
            tiles.push(load(center.x + dx, center.y + dy));
        }
    }

    const results = await Promise.all(tiles);

    const outerSize = isMobile ? 1024 : 2048;
    const outerCanvas = document.createElement('canvas');
    outerCanvas.width = outerSize;
    outerCanvas.height = outerSize;
    const oCtx = outerCanvas.getContext('2d');
    oCtx.imageSmoothingEnabled = true;
    const loTile = outerSize / VISUAL_TILE_GRID;
    for (const { img, tx, ty } of results) {
        const gx = tx - center.x + vhalf;
        const gy = ty - center.y + vhalf;
        oCtx.drawImage(img, gx * loTile, gy * loTile, loTile, loTile);
    }

    // PC: the full-res near canvas is both the display texture and the road mask
    const nearTiles = nearGridTiles();
    if (nearTiles) {
        const nearHalf = (nearTiles - 1) / 2;
        const nearCanvas = document.createElement('canvas');
        nearCanvas.width = nearTiles * TILE_SIZE;
        nearCanvas.height = nearTiles * TILE_SIZE;
        // willReadFrequently keeps it CPU-backed, so getImageData is a plain copy instead of a GPU readback
        const nCtx = nearCanvas.getContext('2d', { willReadFrequently: true });
        for (const { img, tx, ty } of results) {
            const dx = tx - center.x;
            const dy = ty - center.y;
            if (Math.abs(dx) <= nearHalf && Math.abs(dy) <= nearHalf) {
                nCtx.drawImage(img, (dx + nearHalf) * TILE_SIZE, (dy + nearHalf) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
            }
        }
        return { outerCanvas, nearCanvas, nearSize: nearTiles * TILE_SIZE * SCENE_SCALE, maskCtx: nCtx };
    }

    // mobile: the 4x4 inner area is both the road mask and the near display texture
    const innerSpan = (INNER_HALF * 2 + 1) * TILE_SIZE;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = innerSpan;
    tempCanvas.height = innerSpan;
    const tCtx = tempCanvas.getContext('2d');
    for (const { img, tx, ty } of results) {
        const dx = tx - center.x;
        const dy = ty - center.y;
        if (Math.abs(dx) <= INNER_HALF && Math.abs(dy) <= INNER_HALF) {
            tCtx.drawImage(img, (dx + INNER_HALF) * TILE_SIZE, (dy + INNER_HALF) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
    }

    const tempMaskOffset = MASK_OFFSET - (vhalf - INNER_HALF) * TILE_SIZE;
    const innerCanvas = document.createElement('canvas');
    innerCanvas.width = CANVAS_PX;
    innerCanvas.height = CANVAS_PX;
    const iCtx = innerCanvas.getContext('2d', { willReadFrequently: true });
    iCtx.drawImage(tempCanvas, tempMaskOffset, tempMaskOffset, CANVAS_PX, CANVAS_PX, 0, 0, CANVAS_PX, CANVAS_PX);

    return { outerCanvas, nearCanvas: innerCanvas, nearSize: GROUND_SIZE, maskCtx: iCtx };
}

function resetRoadData() {
    pixelData = null;
    roadMask = null;
    rawRoadMask = null;
    waterMask = null;
    nearCenterPixels = new Int32Array(0);
    centerRoadPx = maskPx >> 1;
    centerRoadPy = maskPx >> 1;
    knownRoadPixels = new Int32Array(0);
    lastRoadData = null;
}

function isRoad(px, py) {
    if (!roadMask || px < 0 || py < 0 || px >= maskPx || py >= maskPx) return false;
    return roadMask[py * maskPx + px] === 1;
}

function dilateMask(source) {
    const w = maskPx;
    const size = source.length;
    const rows = new Uint8Array(size);
    for (let y = 0; y < w; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            const i = row + x;
            rows[i] = source[i] | (x > 0 ? source[i - 1] : 0) | (x < w - 1 ? source[i + 1] : 0);
        }
    }
    const next = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
        next[i] = rows[i] | (i >= w ? rows[i - w] : 0) | (i < size - w ? rows[i + w] : 0);
    }
    return next;
}

// gap bridging: road pieces that are NOT connected but come within settings.gapBridge px of each other
// get joined by a 1 px straight line (thickened later by dilation like the rest of the mask).
// Multi-source BFS: every road component grows outward through non-road, non-water pixels for
// ceil(gap/2) steps; where two different components' fronts touch, the pixels they grew from are a
// candidate pair. Each pair of components keeps only its closest pair, and a bridge is skipped if its
// line would cross water. Components under GAP_MIN_COMPONENT px are specks and are left alone.
const GAP_MIN_COMPONENT = 10;
function bridgeGaps(mask, water, gap) {
    const w = maskPx;
    const size = mask.length;
    // 1. label 8-connected road components
    const comp = new Int32Array(size); // 0 = none, else component id (1-based)
    const compSize = [0];
    const stack = new Int32Array(size);
    let next = 0;
    for (let i = 0; i < size; i++) {
        if (!mask[i] || comp[i]) continue;
        next++;
        let count = 0;
        let top = 0;
        stack[top++] = i;
        comp[i] = next;
        while (top) {
            const j = stack[--top];
            count++;
            const x = j % w;
            const y = (j / w) | 0;
            for (let d = 0; d < 8; d++) {
                const nx = x + DX8[d];
                const ny = y + DY8[d];
                if (nx < 0 || ny < 0 || nx >= w || ny >= w) continue;
                const k = ny * w + nx;
                if (mask[k] && !comp[k]) {
                    comp[k] = next;
                    stack[top++] = k;
                }
            }
        }
        compSize.push(count);
    }
    if (next < 2) return 0;

    // 2. grow every real component outward; seeds are its edge pixels
    const maxSteps = Math.ceil(gap / 2);
    const dist = new Uint8Array(size).fill(255);
    const origin = new Int32Array(size).fill(-1);
    const queue = stack; // reuse
    let qHead = 0;
    let qTail = 0;
    for (let i = 0; i < size; i++) {
        if (!mask[i]) continue;
        dist[i] = 0;
        origin[i] = i;
        if (compSize[comp[i]] < GAP_MIN_COMPONENT) continue;
        const x = i % w;
        const y = (i / w) | 0;
        for (let d = 0; d < 8; d++) {
            const nx = x + DX8[d];
            const ny = y + DY8[d];
            if (nx >= 0 && ny >= 0 && nx < w && ny < w && !mask[ny * w + nx]) {
                queue[qTail++] = i;
                break;
            }
        }
    }
    const gap2 = gap * gap;
    const best = new Map(); // component pair -> [d2, a, b]
    while (qHead < qTail) {
        const a = queue[qHead++];
        const ca = comp[a];
        const oa = origin[a];
        const ax = a % w;
        const ay = (a / w) | 0;
        for (let d = 0; d < 8; d++) {
            const nx = ax + DX8[d];
            const ny = ay + DY8[d];
            if (nx < 0 || ny < 0 || nx >= w || ny >= w) continue;
            const b = ny * w + nx;
            if (dist[b] === 255) {
                if (water && water[b]) continue;
                if (dist[a] >= maxSteps) continue;
                dist[b] = dist[a] + 1;
                origin[b] = oa;
                comp[b] = ca;
                queue[qTail++] = b;
                continue;
            }
            const cb = comp[b];
            if (cb === ca || compSize[cb] < GAP_MIN_COMPONENT) continue;
            const ob = origin[b];
            const dx = (oa % w) - (ob % w);
            const dy = ((oa / w) | 0) - ((ob / w) | 0);
            const d2 = dx * dx + dy * dy;
            if (d2 > gap2) continue;
            const key = ca < cb ? ca * 1048576 + cb : cb * 1048576 + ca;
            const prev = best.get(key);
            if (!prev || d2 < prev[0]) best.set(key, [d2, oa, ob]);
        }
    }

    // 3. draw the bridges (Bresenham), skipping any that would cross water
    let bridges = 0;
    const line = [];
    for (const [, a, b] of best.values()) {
        let x0 = a % w;
        let y0 = (a / w) | 0;
        const x1 = b % w;
        const y1 = (b / w) | 0;
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        const ddx = Math.abs(x1 - x0);
        const ddy = -Math.abs(y1 - y0);
        let err = ddx + ddy;
        line.length = 0;
        let wet = false;
        for (;;) {
            const i = y0 * w + x0;
            if (water && water[i]) {
                wet = true;
                break;
            }
            line.push(i);
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= ddy) {
                err += ddy;
                x0 += sx;
            }
            if (e2 <= ddx) {
                err += ddx;
                y0 += sy;
            }
        }
        if (wet) continue;
        for (const i of line) mask[i] = 1;
        bridges++;
    }
    return bridges;
}

// the road color test used by detection (buildRoadMask) and the display recolor (road group).
// exact tile colors in EXTRA_ROAD_COLORS count as road on top of the brightness/blue-tint range
const EXTRA_ROAD_COLORS = [
    [0x49, 0x49, 0x49],
    [0x17, 0x18, 0x18],
    [0x33, 0x35, 0x3c],
    // flat grey: road greys and the building grey (#1c1c1c) interleave by brightness, so greys go in exactly
    [0x21, 0x21, 0x22],
];
// darker blue-grey roads: the road side of the water/road split (blueGreyClass above)
function isDarkRoadColor(r, g, b) {
    return blueGreyClass(r, g, b) === 1;
}

function isRoadColor(r, g, b) {
    for (const c of EXTRA_ROAD_COLORS) {
        if (r === c[0] && g === c[1] && b === c[2]) return true;
    }
    if (isDarkRoadColor(r, g, b)) return true;
    const br = (r + g + b) / 3;
    const blueTint = b - r;
    const minBrightness = Math.min(settings.roadBrightnessMin, settings.roadBrightnessMax);
    const maxBrightness = Math.max(settings.roadBrightnessMin, settings.roadBrightnessMax);
    const minTint = Math.min(settings.roadBlueTintMin, settings.roadBlueTintMax);
    const maxTint = Math.max(settings.roadBlueTintMin, settings.roadBlueTintMax);
    return br >= minBrightness && br <= maxBrightness && blueTint >= minTint && blueTint <= maxTint;
}

function buildRoadMask() {
    const size = maskPx * maskPx;
    const base = new Uint8Array(size);
    // isRoadColor inlined: brightness compared as a sum (br >= min  <=>  r+g+b >= 3*min)
    const minSum = 3 * Math.min(settings.roadBrightnessMin, settings.roadBrightnessMax);
    const maxSum = 3 * Math.max(settings.roadBrightnessMin, settings.roadBrightnessMax);
    const minTint = Math.min(settings.roadBlueTintMin, settings.roadBlueTintMax);
    const maxTint = Math.max(settings.roadBlueTintMin, settings.roadBlueTintMax);
    const extras = EXTRA_ROAD_COLORS.map(([r, g, b]) => (r << 16) | (g << 8) | b);
    const waterKeys = OCEAN_TILE_COLORS.map(([r, g, b]) => (r << 16) | (g << 8) | b);
    // blue-grey family (water vs dark road), inlined from blueGreyClass; divisions only for candidates
    const bgMinSum = 3 * BLUE_GREY.brightnessMin;
    const bgMaxSum = 3 * BLUE_GREY.brightnessMax;
    const split = settings.blueGreySplit;
    const minBlue = settings.blueGreyMinBlue;
    // water map from the raw colors, built in the same pass: particles die on it, and coast cleanup
    // uses it as the stale lookup
    const water = new Uint8Array(size);
    let anyWater = false;

    for (let i = 0, p = 0; i < size; i++, p += 4) {
        const r = pixelData[p];
        const g = pixelData[p + 1];
        const b = pixelData[p + 2];
        const sum = r + g + b;
        const tint = b - r;
        const key = (r << 16) | (g << 8) | b;
        // same precedence as isRoadColor: exact extras, then blue-grey road side, then main range
        let isExtra = false;
        for (let e = 0; e < extras.length; e++) {
            if (extras[e] === key) {
                isExtra = true;
                break;
            }
        }
        if (isExtra) {
            base[i] = 1;
            continue;
        }
        if (g >= r && sum >= bgMinSum && sum <= bgMaxSum) {
            const br = sum / 3;
            const green = (g - r) / br;
            const blue = (b - r) / br;
            if (green <= BLUE_GREY.maxGreenShare && blue >= minBlue && blue <= BLUE_GREY.maxBlueShare) {
                if (green < split) {
                    base[i] = 1;
                } else {
                    water[i] = 1;
                    anyWater = true;
                }
                continue;
            }
        }
        if (sum >= minSum && sum <= maxSum && tint >= minTint && tint <= maxTint) {
            base[i] = 1;
        } else if (g > r) {
            for (let w = 0; w < waterKeys.length; w++) {
                if (waterKeys[w] === key) {
                    water[i] = 1;
                    anyWater = true;
                    break;
                }
            }
        }
    }

    rawRoadMask = base;
    waterMask = water;
    // coast cleanup (same rule as the GPU recolor): road pixels with ORIGINAL water within
    // coastCleanup px stop being road. The water map is built from the raw colors once and never
    // updated, so removed road can't let water creep further along the road network.
    if (settings.coastCleanup > 0 && anyWater) {
        let nearWater = water;
        for (let k = 0; k < settings.coastCleanup; k++) nearWater = dilateMask(nearWater);
        for (let i = 0; i < size; i++) {
            if (base[i] && nearWater[i]) base[i] = 0;
        }
    }
    if (settings.gapBridge > 0) bridgeGaps(base, water, settings.gapBridge);
    roadMask = base;
    for (let pass = 0; pass < settings.roadDilation; pass++) {
        roadMask = dilateMask(roadMask);
    }
}

function roadNeighbors(px, py, prevPx, prevPy) {
    roadNeighborCount = 0;
    for (let d = 0; d < 8; d++) {
        const nx = px + DX8[d];
        const ny = py + DY8[d];
        if (nx === prevPx && ny === prevPy) continue;
        if (isRoad(nx, ny)) {
            roadNeighborBuffer[roadNeighborCount * 2] = nx;
            roadNeighborBuffer[roadNeighborCount * 2 + 1] = ny;
            roadNeighborCount++;
        }
    }
    return roadNeighborCount;
}

function findCenterRoad() {
    const cx = maskPx >> 1;
    const cy = maskPx >> 1;
    for (let r = 0; r < 250; r++) {
        for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
                if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
                const nx = cx + dx;
                const ny = cy + dy;
                if (isRoad(nx, ny) && roadNeighbors(nx, ny, -1, -1) >= 3) {
                    centerRoadPx = nx;
                    centerRoadPy = ny;
                    return true;
                }
            }
        }
    }

    for (let r = 0; r < 250; r++) {
        for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
                if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
                const nx = cx + dx;
                const ny = cy + dy;
                if (isRoad(nx, ny)) {
                    centerRoadPx = nx;
                    centerRoadPy = ny;
                    return true;
                }
            }
        }
    }
    return false;
}

function isWaterPixel(px, py) {
    if (!waterMask || px < 0 || py < 0 || px >= maskPx || py >= maskPx) return false;
    return waterMask[py * maskPx + px] === 1;
}

function isKillColor(px, py) {
    if (!pixelData || px < 0 || py < 0 || px >= maskPx || py >= maskPx) return false;
    const i = (py * maskPx + px) * 4;
    const r = pixelData[i];
    const g = pixelData[i + 1];
    const b = pixelData[i + 2];
    return Math.abs(r - 108) <= settings.killTolerance &&
        Math.abs(g - 108) <= settings.killTolerance &&
        Math.abs(b - 108) <= settings.killTolerance;
}

function collectRoadPixels() {
    const size = maskPx * maskPx;
    let count = 0;
    for (let i = 0; i < size; i++) count += roadMask[i];
    knownRoadPixels = new Int32Array(count);
    const near = [];
    const cx = maskPx >> 1;
    const cy = maskPx >> 1;
    const r2 = settings.spawnRadius * settings.spawnRadius;
    let k = 0;
    for (let py = 0; py < maskPx; py++) {
        const row = py * maskPx;
        const dy = py - cy;
        for (let px = 0; px < maskPx; px++) {
            const i = row + px;
            if (!roadMask[i]) continue;
            knownRoadPixels[k++] = i;
            const dx = px - cx;
            if (dx * dx + dy * dy <= r2) near.push(i);
        }
    }
    nearCenterPixels = Int32Array.from(near);
}

function processRoadMask(maskCtx) {
    maskPx = maskCtx.canvas.width;
    pixelData = maskCtx.getImageData(0, 0, maskPx, maskPx).data;
    buildRoadMask();

    const ci = ((maskPx >> 1) * maskPx + (maskPx >> 1)) * 4;
    const centerColor = `rgb(${pixelData[ci]},${pixelData[ci + 1]},${pixelData[ci + 2]})`;
    const found = findCenterRoad();
    if (found) collectRoadPixels();

    lastRoadData = {
        centerColor,
        found,
        knownRoadCount: knownRoadPixels.length,
        nearCenterCount: nearCenterPixels.length,
    };
    return lastRoadData;
}

function pixelToScene(px, py) {
    scenePoint.x = (px - maskPx / 2) * SCENE_SCALE;
    scenePoint.z = (py - maskPx / 2) * SCENE_SCALE;
    return scenePoint;
}

function visitedHas(buf, fill, key) {
    for (let i = 0; i < fill; i++) if (buf[i] === key) return true;
    return false;
}

function pickNext(count, px, py, prevPx, prevPy, spawnPx, spawnPy, vBuf, vFill) {
    const dirX = px - prevPx;
    const dirY = py - prevPy;
    const dirLen = Math.sqrt(dirX * dirX + dirY * dirY) || 1;
    const ndx = dirX / dirLen;
    const ndy = dirY / dirLen;
    const rawX = px - spawnPx;
    const rawY = py - spawnPy;
    const outLen = Math.sqrt(rawX * rawX + rawY * rawY) || 1;
    const outX = rawX / outLen;
    const outY = rawY / outLen;

    let bestScore = -Infinity;
    _bestX = roadNeighborBuffer[0];
    _bestY = roadNeighborBuffer[1];
    for (let i = 0; i < count; i++) {
        const nx = roadNeighborBuffer[i * 2];
        const ny = roadNeighborBuffer[i * 2 + 1];
        const stepX = nx - px;
        const stepY = ny - py;
        const stepLen = Math.sqrt(stepX * stepX + stepY * stepY) || 1;
        const forward = (stepX / stepLen) * ndx + (stepY / stepLen) * ndy;
        const outward = (stepX / stepLen) * outX + (stepY / stepLen) * outY;
        const visitPen = visitedHas(vBuf, vFill, ny * maskPx + nx) ? -settings.repeatPenalty : 0;
        const score = forward * settings.forwardBias +
            outward * settings.outwardBias +
            visitPen +
            (Math.random() - 0.5) * settings.randomBias;
        if (score > bestScore) {
            bestScore = score;
            _bestX = nx;
            _bestY = ny;
        }
    }
}

function buildSpawnPoints() {
    const basePool = settings.spawnNearCenter && nearCenterPixels.length ? nearCenterPixels : knownRoadPixels;
    const pool = limitToSpawnArea(basePool);
    spawnPoints = [];
    const want = settings.spawnPointCount;
    const step = Math.max(1, Math.floor(pool.length / want));
    // good spawn: an undilated road pixel, not a kill (bridge) color, not water, at a junction-ish spot (3+ road neighbours)
    const isGood = (i) => {
        const px = i % maskPx;
        const py = (i / maskPx) | 0;
        return rawRoadMask[i] === 1 && !isKillColor(px, py) && !waterMask[i] && roadNeighbors(px, py, -1, -1) >= 3;
    };
    for (let s = 0; s < want && s * step < pool.length; s++) {
        // take the first good pixel in this candidate's window, else the candidate itself
        const end = Math.min(pool.length, (s + 1) * step);
        let chosen = pool[s * step];
        for (let j = s * step; j < end; j++) {
            if (isGood(pool[j])) {
                chosen = pool[j];
                break;
            }
        }
        spawnPoints.push([chosen % maskPx, (chosen / maskPx) | 0]);
    }
    if (!spawnPoints.length) spawnPoints.push([centerRoadPx, centerRoadPy]);
}

// keep only road pixels inside the central square of settings.spawnTiles tiles. The pools are
// row-major sorted indices, so the square's rows are one contiguous slice (binary search),
// and only those entries need an x check.
function limitToSpawnArea(pool) {
    const half = (settings.spawnTiles * TILE_SIZE) / 2;
    const lo = Math.max(0, Math.floor(maskPx / 2 - half));
    const hi = Math.min(maskPx, Math.ceil(maskPx / 2 + half));
    if (lo === 0 && hi === maskPx) return pool;
    const lowerBound = (value) => {
        let a = 0;
        let b = pool.length;
        while (a < b) {
            const m = (a + b) >> 1;
            if (pool[m] < value) a = m + 1;
            else b = m;
        }
        return a;
    };
    const start = lowerBound(lo * maskPx);
    const end = lowerBound(hi * maskPx);
    const out = [];
    for (let j = start; j < end; j++) {
        const px = pool[j] % maskPx;
        if (px >= lo && px < hi) out.push(pool[j]);
    }
    return out.length ? out : pool;
}

function randomSpawnPoint() {
    return spawnPoints[Math.floor(Math.random() * spawnPoints.length)] || [centerRoadPx, centerRoadPy];
}

function initAtSpawn(p, spx, spy, ageOffset) {
    p.px = spx;
    p.py = spy;
    p.prevPx = -1;
    p.prevPy = -1;
    p.spawnPx = spx;
    p.spawnPy = spy;
    p.trailHead = 0;
    p.trailFill = 0;
    p.vHead = 0;
    p.vFill = 0;
    p.vBuf[0] = spy * maskPx + spx;
    p.vHead = 1;
    p.vFill = 1;
    p.age = ageOffset || 0;
    p.maxAge = settings.lifetimeMin + Math.floor(Math.random() * (settings.lifetimeMax - settings.lifetimeMin));
    const cnt = roadNeighbors(spx, spy, -1, -1);
    if (cnt) {
        const d = Math.floor(Math.random() * cnt);
        p.prevPx = spx - (roadNeighborBuffer[d * 2] - spx);
        p.prevPy = spy - (roadNeighborBuffer[d * 2 + 1] - spy);
    }
}

function makeParticle(ageOffset) {
    const [spx, spy] = randomSpawnPoint();
    const p = {
        px: 0,
        py: 0,
        prevPx: -1,
        prevPy: -1,
        spawnPx: 0,
        spawnPy: 0,
        vBuf: new Uint32Array(settings.loopMemory),
        vHead: 0,
        vFill: 0,
        age: 0,
        maxAge: 0,
    };
    initAtSpawn(p, spx, spy, ageOffset);
    return p;
}

function respawnParticle(p) {
    const [spx, spy] = randomSpawnPoint();
    initAtSpawn(p, spx, spy, 0);
}

function stepParticle(p) {
    p.age++;
    if (p.age >= p.maxAge) {
        respawnParticle(p);
        return;
    }

    for (let s = 0; s < settings.stepsPerFrame; s++) {
        if (isKillColor(p.px, p.py) || isWaterPixel(p.px, p.py)) {
            respawnParticle(p);
            break;
        }

        p.vBuf[p.vHead] = p.py * maskPx + p.px;
        p.vHead = (p.vHead + 1) % settings.loopMemory;
        if (p.vFill < settings.loopMemory) p.vFill++;

        const cnt = roadNeighbors(p.px, p.py, p.prevPx, p.prevPy);
        if (!cnt) {
            respawnParticle(p);
            break;
        }
        pickNext(cnt, p.px, p.py, p.prevPx, p.prevPy, p.spawnPx, p.spawnPy, p.vBuf, p.vFill);
        p.prevPx = p.px;
        p.prevPy = p.py;
        p.px = _bestX;
        p.py = _bestY;
        // entered water: kill it (respawn) before it gets drawn there
        if (isWaterPixel(p.px, p.py)) {
            respawnParticle(p);
            break;
        }
    }

    pixelToScene(p.px, p.py);
    p.trailBuf[p.trailHead * 2] = scenePoint.x;
    p.trailBuf[p.trailHead * 2 + 1] = scenePoint.z;
    p.trailHead = (p.trailHead + 1) % settings.trailLength;
    if (p.trailFill < settings.trailLength) p.trailFill++;
}

function disposeParticleSystem() {
    if (trailMesh) {
        trailMesh.geometry.dispose();
        trailMesh.material.dispose();
        trailGroup.remove(trailMesh);
        trailMesh = null;
    }
    if (headMesh) {
        headMesh.geometry.dispose();
        headMesh.material.dispose();
        scene.remove(headMesh);
        headMesh = null;
    }
    particles = [];
    trailPos = [];
    trailFlat = prevHead = tgtHead = prevTrail = tgtTrail = null;
}

function initParticleSystem() {
    disposeParticleSystem();

    const count = settings.particleCount;
    const trailLen = settings.trailLength;
    const totalVerts = count * trailLen;
    const allPos = new Float32Array(totalVerts * 3);
    const allCol = new Float32Array(totalVerts * 3);
    headPos = new Float32Array(count * 3);
    trailFlat = allPos;
    tgtHead = new Float32Array(count * 3);
    prevHead = new Float32Array(count * 3);
    tgtTrail = new Float32Array(totalVerts * 3);
    prevTrail = new Float32Array(totalVerts * 3);

    for (let i = 0; i < count; i++) {
        const ageOffset = Math.floor((i / count) * settings.lifetimeMin);
        const p = makeParticle(ageOffset);
        p.trailBuf = new Float32Array(trailLen * 2);
        p.trailHead = 0;
        p.trailFill = 0;
        particles.push(p);
        const colSub = allCol.subarray(i * trailLen * 3, (i + 1) * trailLen * 3);
        for (let j = 0; j < trailLen; j++) {
            const lum = Math.pow(j / (trailLen - 1), settings.trailFalloff);
            colSub[j * 3] = settings.trailRed * lum;
            colSub[j * 3 + 1] = settings.trailGreen * lum;
            colSub[j * 3 + 2] = settings.trailBlue * lum;
        }
        trailPos.push(tgtTrail.subarray(i * trailLen * 3, (i + 1) * trailLen * 3));
    }

    const trailGeo = new THREE.BufferGeometry();
    const trailPosAttr = new THREE.BufferAttribute(allPos, 3);
    const trailColAttr = new THREE.BufferAttribute(allCol, 3);
    trailPosAttr.setUsage(THREE.DynamicDrawUsage);
    trailGeo.setAttribute('position', trailPosAttr);
    trailGeo.setAttribute('color', trailColAttr);
    const segPerParticle = trailLen - 1;
    const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
    const indices = new IndexArray(count * segPerParticle * 2);
    for (let i = 0, k = 0; i < count; i++) {
        const base = i * trailLen;
        for (let s = 0; s < segPerParticle; s++) {
            indices[k++] = base + s;
            indices[k++] = base + s + 1;
        }
    }
    trailGeo.setIndex(new THREE.BufferAttribute(indices, 1));
    trailMesh = new THREE.LineSegments(trailGeo, new THREE.LineBasicMaterial({
        vertexColors: true,
        fog: false,
    }));
    trailMesh.frustumCulled = false;
    trailGroup.add(trailMesh);

    const hGeo = new THREE.BufferGeometry();
    const headPosAttr = new THREE.BufferAttribute(headPos, 3);
    headPosAttr.setUsage(THREE.DynamicDrawUsage);
    hGeo.setAttribute('position', headPosAttr);
    headMesh = new THREE.Points(hGeo, new THREE.PointsMaterial({
        color: new THREE.Color(settings.headColor),
        size: settings.headSize,
        sizeAttenuation: true,
        fog: false,
    }));
    headMesh.frustumCulled = false;
    scene.add(headMesh);
}

function buildRoadDebugMesh() {
    disposeRoadDebugMesh();

    if (!settings.showRoadDebug || !knownRoadPixels.length) return;
    const positions = new Float32Array(knownRoadPixels.length * 3);
    for (let i = 0; i < knownRoadPixels.length; i++) {
        const px = knownRoadPixels[i] % maskPx;
        const py = (knownRoadPixels[i] / maskPx) | 0;
        positions[i * 3] = (px - maskPx / 2) * SCENE_SCALE;
        positions[i * 3 + 1] = 0.02;
        positions[i * 3 + 2] = (py - maskPx / 2) * SCENE_SCALE;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadDebugMesh = new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0x00ff00,
        size: 0.08,
        sizeAttenuation: true,
        fog: false,
    }));
    roadDebugMesh.frustumCulled = false;
    roadDebugMesh.visible = settings.showRoadDebug;
    scene.add(roadDebugMesh);
}

function disposeRoadDebugMesh() {
    if (!roadDebugMesh) return;
    roadDebugMesh.geometry.dispose();
    roadDebugMesh.material.dispose();
    scene.remove(roadDebugMesh);
    roadDebugMesh = null;
}

function updateReadout(spawnPointCount = spawnPoints.length) {
    $readout.textContent = '';
    return;
}

function formatStats(spawnPointCount = spawnPoints.length) {
    if (!lastRoadData) {
        return '';
    }
    return `roads ${lastRoadData.knownRoadCount}, nearby ${lastRoadData.nearCenterCount}, spawns ${spawnPointCount}`;
}

function statusWithStats(message, spawnPointCount = spawnPoints.length) {
    const stats = formatStats(spawnPointCount);
    const cleanMessage = message.replace(/\.$/, '');
    status(stats ? `${cleanMessage} ${stats}` : message);
}

function prepareTraversal() {
    buildSpawnPoints();
    buildRoadDebugMesh();
    initParticleSystem();
    updateReadout(spawnPoints.length);
    return spawnPoints.length;
}

function updateParticles() {
    prevHead.set(tgtHead);
    prevTrail.set(tgtTrail);
    for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        stepParticle(p);

        tgtHead[i * 3] = scenePoint.x;
        tgtHead[i * 3 + 1] = 0.08;
        tgtHead[i * 3 + 2] = scenePoint.z;

        const pb = trailPos[i];
        for (let j = 0; j < settings.trailLength; j++) {
            const age = j - (settings.trailLength - p.trailFill);
            let x;
            let z;
            if (age < 0) {
                x = scenePoint.x;
                z = scenePoint.z;
            } else {
                const idx = (p.trailHead - p.trailFill + age + settings.trailLength) % settings.trailLength;
                x = p.trailBuf[idx * 2];
                z = p.trailBuf[idx * 2 + 1];
            }
            pb[j * 3] = x;
            pb[j * 3 + 1] = 0.06;
            pb[j * 3 + 2] = z;
        }
    }
}

// moves larger than a real step (respawns, first update) snap instead of sliding across the map
function lerpPositions(out, prev, tgt, alpha, jumpSq) {
    for (let k = 0; k < out.length; k += 3) {
        const dx = tgt[k] - prev[k];
        const dz = tgt[k + 2] - prev[k + 2];
        const t = dx * dx + dz * dz > jumpSq ? 1 : alpha;
        out[k] = prev[k] + dx * t;
        out[k + 1] = tgt[k + 1];
        out[k + 2] = prev[k + 2] + dz * t;
    }
}

// alpha: 0..1 progress through the current update interval
function interpolateParticles(alpha) {
    if (!trailMesh || !headMesh || !tgtHead) return;
    const jumpSq = (settings.stepsPerFrame * 2 * SCENE_SCALE) ** 2;
    lerpPositions(headPos, prevHead, tgtHead, alpha, jumpSq);
    lerpPositions(trailFlat, prevTrail, tgtTrail, alpha, jumpSq);
    trailMesh.geometry.attributes.position.needsUpdate = true;
    headMesh.geometry.attributes.position.needsUpdate = true;
}

function reprocessCurrentMask() {
    if (!activeMaskCtx) return;
    running = false;
    // road thresholds also drive the display recolor
    recolorMap();
    try {
        const roadData = processRoadMask(activeMaskCtx);
        if (!roadData.found) {
            disposeParticleSystem();
            disposeRoadDebugMesh();
            status(`No road pixels near center (center=${roadData.centerColor}).`);
            updateReadout();
            return;
        }
        if (!roadData.knownRoadCount) {
            disposeParticleSystem();
            disposeRoadDebugMesh();
            status('No road pixels found.');
            updateReadout();
            return;
        }
        const spawnPointCount = prepareTraversal();
        running = true;
        statusWithStats(`Updated particles at ${formatValue(Number($lat.value))}, ${formatValue(Number($lng.value))}.`, spawnPointCount);
        updateReadout(spawnPointCount);
    } catch (error) {
        console.warn('Mask processing failed:', error);
        status('Pixel read blocked - cannot detect roads.');
    }
}

function scheduleRebuild(reprocessMask) {
    pendingMaskRebuild = pendingMaskRebuild || reprocessMask;
    if (pixelData) running = false;
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => {
        if (!pixelData) {
            if (!mapLoadInProgress) autoLoadCurrentMap();
            pendingMaskRebuild = false;
            return;
        }
        if (pendingMaskRebuild) reprocessCurrentMask();
        else {
            running = false;
            const spawnPointCount = prepareTraversal();
            running = true;
            statusWithStats(`Updated particles at ${formatValue(Number($lat.value))}, ${formatValue(Number($lng.value))}.`, spawnPointCount);
            updateReadout(spawnPointCount);
        }
        pendingMaskRebuild = false;
    }, 180);
}

function autoLoadCurrentMap() {
    clearTimeout(autoLoadTimer);
    autoLoadTimer = setTimeout(() => {
        if (pixelData || mapLoadInProgress) return;
        const current = readLocationInputs();
        status('Auto-loading map for current settings...');
        run(current.lat, current.lng, current.zoom);
    }, 160);
}

function normalizeLatLng(lat, lng) {
    return {
        lat: Math.min(85, Math.max(-85, lat)),
        lng: Math.min(180, Math.max(-180, lng)),
    };
}

async function run(lat, lng, zoom) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(zoom)) {
        status('Enter a valid latitude, longitude, and zoom.');
        return;
    }
    const serial = ++requestSerial;
    mapLoadInProgress = true;
    const point = normalizeLatLng(lat, lng);
    const safeZoom = clampZoom(zoom);
    setLocationInputs(point.lat, point.lng, safeZoom);
    updatePickerMarker(point.lat, point.lng, safeZoom);
    running = false;
    clearTimeout(rebuildTimer);
    pendingMaskRebuild = false;
    status(`Fetching tiles at z${safeZoom}...`);
    resetRoadData();
    activeMaskCtx = null;
    disposeParticleSystem();
    disposeRoadDebugMesh();

    try {
        const { outerCanvas, nearCanvas, nearSize, maskCtx } = await fetchTiles(point.lat, point.lng, safeZoom);
        if (serial !== requestSerial) return;
        activeMaskCtx = maskCtx;
        applyMapTexture(outerCanvas, nearCanvas, nearSize);
        status('Tiles loaded. Reading pixels...');

        const roadData = processRoadMask(maskCtx);
        if (!roadData.found) {
            disposeRoadDebugMesh();
            status(`No road pixels near center (center=${roadData.centerColor}).`);
            updateReadout();
            return;
        }
        if (!roadData.knownRoadCount) {
            disposeRoadDebugMesh();
            status('No road pixels found.');
            updateReadout();
            return;
        }

        const spawnPointCount = prepareTraversal();
        running = true;
        statusWithStats(`Loaded ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} at z${safeZoom}.`, spawnPointCount);
        updateReadout(spawnPointCount);
    } catch (error) {
        if (serial !== requestSerial) return;
        console.warn('Tile fetch failed:', error);
        status('Tile fetch failed.');
    } finally {
        if (serial === requestSerial) mapLoadInProgress = false;
    }
}

document.getElementById('location-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const lat = Number($lat.value);
    const lng = Number($lng.value);
    const zoom = Number($zoom.value);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(zoom)) {
        status('Enter a valid latitude, longitude, and zoom.');
        return;
    }
    run(lat, lng, zoom);
});

document.getElementById('use-ip-btn').addEventListener('click', async () => {
    status('Looking up IP location...');
    try {
        const response = await fetch('../location.php');
        if (!response.ok) throw new Error(`Location lookup failed with ${response.status}`);
        const data = await response.json();
        run(Number(data.lat), Number(data.lon), Number($zoom.value));
    } catch (error) {
        console.warn('Location lookup failed:', error);
        status('IP location failed.');
    }
});

document.getElementById('reset-settings-btn').addEventListener('click', () => {
    Object.assign(settings, DEFAULT_SETTINGS);
    syncControls();
    controls.autoRotateSpeed = settings.autoRotateSpeed;
    syncHexUniforms();
    applyFog();
    syncClouds();
    syncSunrise();
    oceanRgb = hexToRgb(settings.oceanColor);
    for (const key in colorGroupUi) colorGroupUi[key].set(COLOR_GROUP_DEFAULTS[key]);
    setRoadColor(DEFAULT_ROAD_COLOR);
    reprocessCurrentMask();
});

// color sampler: click the 3D map to read the original tile color under the cursor
const $sampleBtn = document.getElementById('sample-btn');
const $sampleList = document.getElementById('sample-list');
const MAX_SAMPLES = 12;
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let sampling = false;

function toHex(r, g, b) {
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

// the renderer treats tile textures as linear and outputs sRGB, so the screen is brighter than the tile data
function linearToScreen(v) {
    const c = v / 255;
    const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, s)) * 255);
}

function setSampling(on) {
    sampling = on;
    $sampleBtn.setAttribute('aria-pressed', String(on));
    $sampleBtn.querySelector('.btn-face').textContent = on ? 'Sample: On' : 'Sample: Off';
    renderer.domElement.style.cursor = on ? 'crosshair' : '';
}

function addSample(r, g, b, inner) {
    const hex = toHex(r, g, b);
    const isRoad = isRoadColor(r, g, b);
    const screenHex = toHex(...displayColor(r, g, b).map(linearToScreen));

    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = screenHex;
    swatch.title = 'as seen on screen';
    const text = document.createElement('span');
    text.textContent = `tile ${hex}  rgb(${r}, ${g}, ${b})`;
    const detail = document.createElement('small');
    detail.textContent = [
        `on screen ≈ ${screenHex}`,
        `brightness ${Math.round((r + g + b) / 3)}, blue tint ${b - r}`,
        isRoad ? 'road' : null,
        isWaterColor(r, g, b) ? 'water' : null,
        !isRoad && !isWaterColor(r, g, b) &&
            !colorGroupList.some((grp) => grp.members.some((m) => m[0] === r && m[1] === g && m[2] === b)) ? 'unmatched' : null,
        inner ? null : 'outer ring (downscaled)',
    ].filter(Boolean).join(' · ');
    text.appendChild(detail);
    const actions = document.createElement('span');
    actions.className = 'sample-actions';
    for (const key in colorGroupUi) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'mini-btn';
        addBtn.textContent = `+ ${colorGroupUi[key].label}`;
        addBtn.title = `add this tile color to the ${key} group`;
        addBtn.addEventListener('click', () => colorGroupUi[key].add(hex));
        actions.appendChild(addBtn);
    }
    item.append(swatch, text, actions);
    $sampleList.prepend(item);
    while ($sampleList.children.length > MAX_SAMPLES) $sampleList.lastChild.remove();
}

// color group menus (background, building): one display color for a list of tile colors
function rgbToHex([r, g, b]) {
    return toHex(r, g, b);
}

function setupColorGroup(key, label) {
    const group = colorGroups[key];
    const $list = document.getElementById(`${key}-group-list`);
    const $color = document.getElementById(`${key}-group-color`);

    function render() {
        $list.textContent = '';
        group.members.forEach((member, index) => {
            const row = document.createElement('div');
            row.className = 'replacement-row';

            const fromInput = document.createElement('input');
            fromInput.type = 'color';
            fromInput.value = rgbToHex(member);
            fromInput.title = 'tile color';
            const text = document.createElement('span');
            text.textContent = fromInput.value;
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'mini-btn';
            removeBtn.textContent = '×';
            removeBtn.title = `remove from ${key} group`;

            fromInput.addEventListener('input', () => {
                group.members[index] = hexToRgb(fromInput.value);
                text.textContent = fromInput.value;
                scheduleDisplayRefresh();
            });
            removeBtn.addEventListener('click', () => {
                group.members.splice(index, 1);
                render();
                scheduleDisplayRefresh();
            });

            row.append(fromInput, text, removeBtn);
            $list.appendChild(row);
        });
    }

    function set({ members, to }) {
        group.members = members.map(hexToRgb);
        group.to = hexToRgb(to);
        $color.value = to;
        render();
    }

    function add(hex) {
        const rgb = hexToRgb(hex);
        if (!group.members.some((m) => m.every((v, i) => v === rgb[i]))) group.members.push(rgb);
        render();
        scheduleDisplayRefresh();
    }

    $color.addEventListener('input', () => {
        group.to = hexToRgb($color.value);
        scheduleDisplayRefresh();
    });
    document.getElementById(`${key}-group-add`).addEventListener('click', () => add('#808080'));
    set(COLOR_GROUP_DEFAULTS[key]);
    return { label, set, add };
}

const colorGroupUi = {
    background: setupColorGroup('background', 'Background'),
    building: setupColorGroup('building', 'Building'),
};

// road group menu: one display color for all detected road pixels
const $roadColor = document.getElementById('road-color');
function setRoadColor(hex) {
    roadRgb = hexToRgb(hex);
    $roadColor.value = hex;
}
$roadColor.addEventListener('input', () => {
    roadRgb = hexToRgb($roadColor.value);
    scheduleDisplayRefresh();
});
setRoadColor(DEFAULT_ROAD_COLOR);

$sampleBtn.addEventListener('click', () => setSampling(!sampling));
document.getElementById('sample-clear-btn').addEventListener('click', () => {
    $sampleList.textContent = '';
});

renderer.domElement.addEventListener('click', (event) => {
    if (!sampling || !mapSourceCanvases) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointerNdc, camera);
    // inner plane sits just above the outer one, so the nearest hit prefers the full-res inner tiles
    const hit = raycaster.intersectObjects([innerMapPlane, mapPlane], false)[0];
    if (!hit || !hit.uv) return;
    const inner = hit.object === innerMapPlane;
    const source = inner ? mapSourceCanvases.innerCanvas : mapSourceCanvases.outerCanvas;
    const x = Math.min(source.width - 1, Math.max(0, Math.floor(hit.uv.x * source.width)));
    const y = Math.min(source.height - 1, Math.max(0, Math.floor((1 - hit.uv.y) * source.height)));
    try {
        const [r, g, b] = source.getContext('2d').getImageData(x, y, 1, 1).data;
        addSample(r, g, b, inner);
    } catch (error) {
        console.warn('Color sample failed:', error);
        status('Color sample blocked - cannot read pixels.');
    }
});

window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    renderer.getDrawingBufferSize(sunriseUniforms.uResolution.value);
});

// UI shadows from the actual sun. The sun sits in the east at the same low elevation the cloud shadows
// use (tan(elevation) = 1 / SUNRISE_SHADOW_LENGTH, ~32 degrees). Every 500 ms its direction is converted
// into camera/view space; each UI plate is treated as a flat card floating UI_LIFT_PX above the page,
// and its shadow lands where a ray from the sun through the card hits the page:
//   offset = -lift * sun.xy / sun.z   (view space; CSS y is flipped)
// so both direction and length follow the sun as the camera orbits. The plates' clip-path shapes
// cast their own outlines because drop-shadow follows the clipped shape. The offset goes to CSS
// variables --shadow-x/--shadow-y in units of 6px (the resting shadow length in styles.css).
const SUN_ELEVATION = Math.atan(1 / SUNRISE_SHADOW_LENGTH);
const SUN_DIRECTION = new THREE.Vector3(Math.cos(SUN_ELEVATION), Math.sin(SUN_ELEVATION), 0); // toward the sun: east, up
const UI_LIFT_PX = 10;
const UI_SHADOW_MAX_PX = 26;
const UI_SHADOW_INTERVAL_MS = 250;
const _sunInView = new THREE.Vector3();
let lastUiShadowMs = -Infinity;

// sunrise overlay follows the real east every frame (just two uniforms): the on-screen direction of
// east from the screen center, and how much the camera's horizontal heading faces east
const _eastOrigin = new THREE.Vector3();
const _eastPoint = new THREE.Vector3();
function updateSunriseDirection() {
    _eastOrigin.set(0, 0, 0).project(camera);
    _eastPoint.set(10, 0, 0).project(camera);
    const dx = (_eastPoint.x - _eastOrigin.x) * innerWidth;
    const dy = (_eastPoint.y - _eastOrigin.y) * innerHeight; // GL y up, same as the overlay's uv
    const length = Math.hypot(dx, dy) || 1;
    sunriseUniforms.uSunScreenDir.value.set(dx / length, dy / length);
    // camera looks at the center, so its horizontal heading is -position.xz; east is +x
    const heading = Math.hypot(camera.position.x, camera.position.z) || 1;
    const facing = -camera.position.x / heading; // 1 = facing east, -1 = sun behind the camera
    sunriseUniforms.uSunFacing.value = THREE.MathUtils.smoothstep(facing, -0.3, 0.9);
}
function updateUiShadow(nowMs) {
    if (nowMs - lastUiShadowMs < UI_SHADOW_INTERVAL_MS) return;
    lastUiShadowMs = nowMs;
    camera.updateMatrixWorld();
    _sunInView.copy(SUN_DIRECTION).transformDirection(camera.matrixWorldInverse);
    const towardViewer = Math.max(_sunInView.z, 0.15); // sun behind the page plane: clamp to a long shadow
    let ox = -UI_LIFT_PX * _sunInView.x / towardViewer;
    let oy = UI_LIFT_PX * _sunInView.y / towardViewer;
    const length = Math.hypot(ox, oy);
    if (length > UI_SHADOW_MAX_PX) {
        ox *= UI_SHADOW_MAX_PX / length;
        oy *= UI_SHADOW_MAX_PX / length;
    }
    const root = document.documentElement.style;
    root.setProperty('--shadow-x', (ox / 6).toFixed(3));
    root.setProperty('--shadow-y', (oy / 6).toFixed(3));
}

// same loop as the landing page (js/map-scene.js): particle steps run on elapsed time
// (stepInterval frames at 60fps) and are interpolated, so speed doesn't depend on frame rate
let stepAcc = 0;
let lastFrameMs = performance.now();
// Water wave clock. The color hold is counted in whole frames from a smoothed frame time, not
// compared against raw ms: 32ms is only ~1ms over 2 frames at 60Hz (or 3 at 90Hz, 4 at 120Hz), so
// phone frame jitter flipped the hold between 2 and 3 frames and the wave stuttered. The phase is
// also wrapped to one wave period so sin() stays precise on mobile GPUs after the page is open a while.
let frameMsAvg = 1000 / 60;
let hexHoldFrames = 2;
let hexFramesSince = 0;
let hexPhaseTime = 0;
let hexPendingMs = 0;
function updateHexClock(dtMs) {
    if (dtMs > 0 && dtMs < 100) frameMsAvg += (dtMs - frameMsAvg) * 0.05;
    // hysteresis so a frame time sitting between two counts doesn't flap
    const ideal = settings.hexColorHoldMs / frameMsAvg;
    if (Math.abs(ideal - hexHoldFrames) > 0.65) hexHoldFrames = Math.round(ideal);
    hexHoldFrames = Math.max(1, hexHoldFrames);
    hexPendingMs += dtMs;
    if (++hexFramesSince < hexHoldFrames) return;
    hexFramesSince = 0;
    const period = (2 * Math.PI) / Math.max(settings.hexSpeed, 1e-3);
    hexPhaseTime = (hexPhaseTime + hexPendingMs / 1000) % period;
    hexPendingMs = 0;
    hexUniforms.uTime.value = hexPhaseTime;
}

(function animate() {
    requestAnimationFrame(animate);
    frame++;

    const nowMs = performance.now();
    const dtMs = Math.min(nowMs - lastFrameMs, 100);
    stepAcc += dtMs;
    lastFrameMs = nowMs;
    const stepMs = settings.stepInterval * 1000 / 60;
    if (running && pixelData && particles.length) {
        let updates = 0;
        while (stepAcc >= stepMs && updates < 3) {
            updateParticles();
            stepAcc -= stepMs;
            updates++;
        }
        if (stepAcc >= stepMs) stepAcc = 0;
        interpolateParticles(stepAcc / stepMs);
    } else {
        stepAcc = 0;
    }

    updateHexClock(dtMs);
    updateClouds(dtMs / 1000);
    controls.update(dtMs / 1000);
    updateUiShadow(nowMs);
    updateSunriseDirection();
    renderer.render(scene, camera);
})();

run(FALLBACK_LOCATION.lat, FALLBACK_LOCATION.lng, DEFAULT_ZOOM);
