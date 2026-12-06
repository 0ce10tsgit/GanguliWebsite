import { FALLBACK_LOCATION, fetchVisitorLocation } from './location.js';
import { run, toggleDiagnostics, toggleRoadDebug } from './map-scene.js';

const cityInfoBtn = document.getElementById('city-info-control');
const cityTooltip = document.getElementById('city-tooltip');
const cityLabel = document.getElementById('city');
const debugToggle = document.getElementById('debug-toggle');
const roadDebugToggle = document.getElementById('road-debug-toggle');
const trashPandaLogin = document.getElementById('trash-panda-login');

const auth0Client = await window.auth0.createAuth0Client({
    domain: 'authtrashpanda.us.auth0.com',
    clientId: 'xJBR1dVu6s9PKCFdGDofTCnUlbJmyIdr',
    authorizationParams: {
        redirect_uri: window.location.origin
    }
});

if (window.location.search.includes('code=') && window.location.search.includes('state=')) {
    await auth0Client.handleRedirectCallback();
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
}

trashPandaLogin.addEventListener('click', async () => {
    if (await auth0Client.isAuthenticated()) {
        await auth0Client.logout({
            logoutParams: { returnTo: window.location.origin }
        });
        return;
    }

    await auth0Client.loginWithRedirect();
});

cityInfoBtn.addEventListener('click', () => {
    cityTooltip.classList.toggle('visible');
});

document.addEventListener('click', (event) => {
    if (!cityInfoBtn.contains(event.target)) cityTooltip.classList.remove('visible');
});

debugToggle.addEventListener('click', toggleDiagnostics);
roadDebugToggle.addEventListener('click', toggleRoadDebug);

fetchVisitorLocation()
    .then(({ lat, lon, city, regionName, country }) => {
        cityLabel.textContent = [city, regionName || country].filter(Boolean).join(', ') || FALLBACK_LOCATION.label;
        run(lat, lon);
    })
    .catch(() => {
        cityLabel.textContent = FALLBACK_LOCATION.label;
        run(FALLBACK_LOCATION.lat, FALLBACK_LOCATION.lon);
    });