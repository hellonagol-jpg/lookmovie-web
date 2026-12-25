(() => {
  'use strict';

  const TMDB_KEY = '8265bd1679663a7ea12ac168da84d2e8';
  const TMDB_BASE = 'https://api.themoviedb.org/3';
  const IMG_W342 = 'https://image.tmdb.org/t/p/w342';
  const IMG_W780 = 'https://image.tmdb.org/t/p/w780';
  const IMG_W1280 = 'https://image.tmdb.org/t/p/w1280';
  const FALLBACK_POSTER = 'assets/icon-512.png';

  const DEFAULT_PROFILES = [
    { id: 'justin', name: 'Justin', avatar: 'assets/avatars/ness.png' },
    { id: 'jocelyn', name: 'Jocelyn', avatar: 'assets/avatars/jinx.png' },
    { id: 'aurora', name: 'Aurora', avatar: 'assets/avatars/pilgor.png' }
  ];

  const GENRES = [
    { id: '', name: 'All' },
    { id: '28', name: 'Action' },
    { id: '35', name: 'Comedy' },
    { id: '18', name: 'Drama' },
    { id: '27', name: 'Horror' },
    { id: '878', name: 'Sci-Fi' },
    { id: '53', name: 'Thriller' },
    { id: '10749', name: 'Romance' },
    { id: '16', name: 'Animation' },
    { id: '80', name: 'Crime' }
  ];

  const state = {
    profiles: [],
    activeProfile: null,
    view: 'home',
    heroItems: [],
    heroIndex: 0,
    heroTimer: null,
    activeDetail: null,
    activeGenre: '',
    searchTimer: null
  };

  // --- Storage Helpers (per-profile) ---
  const loadJSON = (k, fallback) => {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const saveJSON = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  };

  const pKey = (suffix) => `lmw_${state.activeProfile ? state.activeProfile.id : 'default'}_${suffix}`;
  const getFavs = () => loadJSON(pKey('favs'), []);
  const setFavs = (arr) => saveJSON(pKey('favs'), arr);
  const getWatchlist = () => loadJSON(pKey('watchlist'), []);
  const setWatchlist = (arr) => saveJSON(pKey('watchlist'), arr);
  const getKeepWatching = () => loadJSON(pKey('kw'), []);
  const setKeepWatching = (arr) => saveJSON(pKey('kw'), arr);
  const getRecentSearches = () => loadJSON(pKey('recent'), []);
  const setRecentSearches = (arr) => saveJSON(pKey('recent'), arr);

  const itemKey = (item) => `${item.media_type || (item.first_air_date ? 'tv' : 'movie')}:${item.id}`;
  const normalizeItem = (raw, forcedType) => {
    const mediaType = forcedType || raw.media_type || (raw.first_air_date && !raw.release_date ? 'tv' : 'movie');
    return {
      id: raw.id,
      media_type: mediaType,
      title: raw.title || raw.name || 'Untitled',
      overview: raw.overview || '',
      poster_path: raw.poster_path || '',
      backdrop_path: raw.backdrop_path || '',
      vote_average: Number(raw.vote_average || 0),
      year: (raw.release_date || raw.first_air_date || '').slice(0, 4) || ''
    };
  };

  const getWatchUrl = () => 'https://lookmovie.ag/';

  const copyTitleForSearch = (item, overrideText) => {
    const text = overrideText || (item && item.title) || '';
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(`Copied "${text}" — paste in LookMovie`);
      }).catch(() => {});
    }
  };

  const getShowCastProgress = () => loadJSON(pKey('cast_ep'), {});
  const saveShowCastProgress = (tvId, season, episode) => {
    const map = getShowCastProgress();
    map[String(tvId)] = { season: Number(season), episode: Number(episode), updatedAt: Date.now() };
    saveJSON(pKey('cast_ep'), map);
  };

  const openInWebVideoCaster = (item, season, episode) => {
    if (!item) return;
    const label = (season && episode) ? `${item.title} S${season} E${episode}` : item.title;
    markKeepWatching(item);
    if (item.media_type === 'tv' && season && episode) {
      saveShowCastProgress(item.id, season, episode);
      updateNextEpisodeButton(item);
    }
    copyTitleForSearch(item, label);
    const targetUrl = encodeURIComponent('https://lookmovie.ag/');
    const wvcUrl = `wvc-x-callback://open?url=${targetUrl}`;
    // Launch Web Video Caster on iOS/Android
    window.location.href = wvcUrl;
  };

  const updateNextEpisodeButton = (item) => {
    const btn = document.getElementById('detail-cast-next');
    if (!btn) return;
    if (!item || item.media_type !== 'tv') {
      btn.classList.add('hidden');
      return;
    }
    const prog = getShowCastProgress()[String(item.id)];
    if (!prog) {
      btn.classList.add('hidden');
      return;
    }
    const nextEp = prog.episode + 1;
    btn.classList.remove('hidden');
    btn.textContent = `⏭ Cast Next Episode (S${prog.season} E${nextEp})`;
    btn.onclick = () => openInWebVideoCaster(item, prog.season, nextEp);
  };

  // --- Toast ---
  let toastTimer = null;
  const showToast = (msg) => {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  };

  // --- TMDB Fetch ---
  const tmdb = async (path, params = {}) => {
    const url = new URL(`${TMDB_BASE}${path}`);
    url.searchParams.set('api_key', TMDB_KEY);
    url.searchParams.set('language', 'en-US');
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    });
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    return res.json();
  };

  // --- Profiles ---
  const initProfiles = () => {
    const savedV2 = loadJSON('lmw_profiles_v2', null);
    state.profiles = (Array.isArray(savedV2) && savedV2.length) ? savedV2 : DEFAULT_PROFILES.slice();
    saveJSON('lmw_profiles_v2', state.profiles);
    localStorage.removeItem('lmw_profiles');
    const savedId = localStorage.getItem('lmw_active_profile');
    const found = state.profiles.find((p) => p.id === savedId);
    renderProfileGrid();
    if (found) {
      selectProfile(found, true);
    } else {
      localStorage.removeItem('lmw_active_profile');
      document.getElementById('profile-screen').classList.remove('hidden');
      document.getElementById('app-shell').classList.add('hidden');
    }
  };

  const renderProfileGrid = () => {
    const grid = document.getElementById('profile-grid');
    grid.innerHTML = '';
    state.profiles.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'profile-tile';
      btn.innerHTML = `<img src="${p.avatar}" alt="${escapeHtml(p.name)}" /><span>${escapeHtml(p.name)}</span>`;
      btn.addEventListener('click', () => selectProfile(p, false));
      grid.appendChild(btn);
    });
  };

  const selectProfile = (profile, skipToast) => {
    state.activeProfile = profile;
    localStorage.setItem('lmw_active_profile', profile.id);
    document.getElementById('header-avatar').src = profile.avatar;
    document.getElementById('settings-profile-label').textContent = `Signed in as ${profile.name}`;
    document.getElementById('profile-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    switchView('home');
    if (!skipToast) showToast(`Welcome, ${profile.name}`);
  };

  // --- Navigation ---
  const switchView = (view) => {
    state.view = view;
    document.querySelectorAll('.app-view').forEach((el) => el.classList.add('hidden'));
    document.querySelectorAll('.cat-chip').forEach((c) => c.classList.toggle('active', c.dataset.view === view));
    document.querySelectorAll('.tab-btn').forEach((t) => t.classList.toggle('active', t.dataset.view === view));

    if (view === 'home') {
      document.getElementById('view-home').classList.remove('hidden');
      loadHome();
    } else if (view === 'search') {
      document.getElementById('view-search').classList.remove('hidden');
      renderRecentSearches();
      renderGenreChips('search-genre-chips', (gid) => {
        state.activeGenre = gid;
        if (gid) loadSearchByGenre(gid);
        else document.getElementById('search-results').innerHTML = '';
      });
      setTimeout(() => document.getElementById('search-input').focus(), 120);
    } else if (view === 'settings') {
      document.getElementById('view-settings').classList.remove('hidden');
    } else {
      document.getElementById('view-grid').classList.remove('hidden');
      loadGridView(view);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // --- Home & Hero ---
  let homeLoaded = false;
  const loadHome = async () => {
    renderPersonalShelves();
    if (homeLoaded) return;
    homeLoaded = true;
    try {
      const [trending, movies, tv, netflix, prime, topRated] = await Promise.all([
        tmdb('/trending/all/week'),
        tmdb('/movie/now_playing'),
        tmdb('/tv/popular'),
        tmdb('/discover/tv', { with_networks: '213', sort_by: 'popularity.desc' }),
        tmdb('/discover/tv', { with_networks: '1024', sort_by: 'popularity.desc' }),
        tmdb('/movie/top_rated')
      ]);

      const tItems = (trending.results || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').map((x) => normalizeItem(x));
      state.heroItems = tItems.filter((x) => x.backdrop_path).slice(0, 6);
      renderHero(0);
      startHeroAutoScroll();

      const shelves = [
        { id: 'trending', title: '🔥 Trending Now', items: tItems.slice(0, 18) },
        { id: 'movies', title: '🎬 Latest Movies', items: (movies.results || []).map((x) => normalizeItem(x, 'movie')).slice(0, 18) },
        { id: 'tv', title: '📺 Popular TV Shows', items: (tv.results || []).map((x) => normalizeItem(x, 'tv')).slice(0, 18) },
        { id: 'netflix', title: 'N Netflix Originals', items: (netflix.results || []).map((x) => normalizeItem(x, 'tv')).slice(0, 18) },
        { id: 'prime', title: '▶ Prime Video', items: (prime.results || []).map((x) => normalizeItem(x, 'tv')).slice(0, 18) },
        { id: 'top', title: '★ Top Rated Movies', items: (topRated.results || []).map((x) => normalizeItem(x, 'movie')).slice(0, 18) }
      ];
      const host = document.getElementById('home-shelves');
      shelves.forEach((s) => host.appendChild(buildShelfElement(s.id, s.title, s.items)));
    } catch {
      document.getElementById('hero-title').textContent = 'Could not load catalog';
      document.getElementById('hero-overview').textContent = 'Check your connection and pull to refresh.';
    }
  };

  const renderPersonalShelves = () => {
    const host = document.getElementById('home-shelves');
    host.querySelectorAll('.personal-shelf').forEach((el) => el.remove());
    const wl = getWatchlist();
    const kw = getKeepWatching();
    const frag = document.createDocumentFragment();
    if (kw.length) {
      const el = buildShelfElement('kw', '▶ Keep Watching', kw);
      el.classList.add('personal-shelf');
      frag.appendChild(el);
    }
    if (wl.length) {
      const el = buildShelfElement('wl', 'Watchlist', wl);
      el.classList.add('personal-shelf');
      frag.appendChild(el);
    }
    host.insertBefore(frag, host.firstChild);
  };

  const renderHero = (idx) => {
    if (!state.heroItems.length) return;
    state.heroIndex = (idx + state.heroItems.length) % state.heroItems.length;
    const item = state.heroItems[state.heroIndex];
    document.getElementById('hero-backdrop').style.backgroundImage =
      item.backdrop_path ? `url("${IMG_W1280}${item.backdrop_path}")` : 'none';
    document.getElementById('hero-type').textContent = item.media_type === 'tv' ? 'TV SHOW' : 'MOVIE';
    document.getElementById('hero-rating').textContent = `★ ${item.vote_average ? item.vote_average.toFixed(1) : '—'}`;
    document.getElementById('hero-year').textContent = item.year || 'NEW';
    document.getElementById('hero-title').textContent = item.title;
    document.getElementById('hero-overview').textContent = item.overview || '';

    const dots = document.getElementById('hero-dots');
    dots.innerHTML = '';
    state.heroItems.forEach((_, i) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = `hero-dot ${i === state.heroIndex ? 'active' : ''}`;
      d.setAttribute('aria-label', `Slide ${i + 1}`);
      d.addEventListener('click', () => {
        renderHero(i);
        startHeroAutoScroll();
      });
      dots.appendChild(d);
    });
  };

  const startHeroAutoScroll = () => {
    clearInterval(state.heroTimer);
    state.heroTimer = setInterval(() => {
      if (state.view === 'home' && document.getElementById('detail-modal').classList.contains('hidden')) {
        renderHero(state.heroIndex + 1);
      }
    }, 6500);
  };

  const buildShelfElement = (id, title, items) => {
    const wrap = document.createElement('div');
    wrap.className = 'shelf';
    wrap.dataset.shelf = id;
    wrap.innerHTML = `
      <div class="shelf-header">
        <h3 class="shelf-title">${escapeHtml(title)}</h3>
        <span class="shelf-count">${items.length}</span>
      </div>
      <div class="shelf-track"></div>
    `;
    const track = wrap.querySelector('.shelf-track');
    items.forEach((it) => track.appendChild(buildPosterCard(it)));
    return wrap;
  };

  const buildPosterCard = (item) => {
    const card = document.createElement('div');
    card.className = 'poster-card';
    const poster = item.poster_path ? `${IMG_W342}${item.poster_path}` : FALLBACK_POSTER;
    const rate = item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '';
    card.innerHTML = `
      <div class="poster-wrap">
        <img src="${poster}" alt="${escapeHtml(item.title)}" loading="lazy" />
        ${rate ? `<div class="poster-badge">${rate}</div>` : ''}
        <div class="poster-type">${item.media_type === 'tv' ? 'TV' : 'HD'}</div>
      </div>
      <div class="card-title">${escapeHtml(item.title)}</div>
      <div class="card-sub">${escapeHtml(item.year || (item.media_type === 'tv' ? 'Series' : 'Movie'))}</div>
    `;
    card.addEventListener('click', () => openDetail(item));
    return card;
  };

  // --- Grid Views ---
  const renderGenreChips = (containerId, onPick) => {
    const box = document.getElementById(containerId);
    box.innerHTML = '';
    GENRES.forEach((g) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `genre-chip ${state.activeGenre === g.id ? 'active' : ''}`;
      b.textContent = g.name;
      b.addEventListener('click', () => {
        state.activeGenre = g.id;
        box.querySelectorAll('.genre-chip').forEach((el) => el.classList.toggle('active', el === b));
        onPick(g.id);
      });
      box.appendChild(b);
    });
  };

  const loadGridView = async (view) => {
    const titleEl = document.getElementById('grid-title');
    const subEl = document.getElementById('grid-sub');
    const genreBox = document.getElementById('genre-chips');
    const container = document.getElementById('grid-container');
    const emptyEl = document.getElementById('grid-empty');
    container.innerHTML = '';
    emptyEl.classList.add('hidden');
    genreBox.classList.add('hidden');

    if (view === 'favorites') {
      const favs = getFavs();
      titleEl.textContent = '★ Favorites';
      subEl.textContent = `${state.activeProfile ? state.activeProfile.name + "'s" : ''} saved titles (${favs.length})`;
      if (!favs.length) emptyEl.classList.remove('hidden');
      else favs.forEach((it) => container.appendChild(buildPosterCard(it)));
      return;
    }

    if (view === 'watchlist') {
      const wl = getWatchlist();
      titleEl.textContent = 'Watchlist';
      subEl.textContent = `${state.activeProfile ? state.activeProfile.name + "'s" : ''} queue (${wl.length})`;
      if (!wl.length) emptyEl.classList.remove('hidden');
      else wl.forEach((it) => container.appendChild(buildPosterCard(it)));
      return;
    }

    genreBox.classList.remove('hidden');
    const fetchAndRender = async (gid) => {
      container.innerHTML = '';
      try {
        let data;
        let forced = 'movie';
        if (view === 'movies') {
          titleEl.textContent = 'Movies';
          subEl.textContent = 'Popular movies';
          data = await tmdb('/discover/movie', { sort_by: 'popularity.desc', with_genres: gid });
          forced = 'movie';
        } else if (view === 'tv') {
          titleEl.textContent = 'TV Shows';
          subEl.textContent = 'Popular series';
          data = await tmdb('/discover/tv', { sort_by: 'popularity.desc', with_genres: gid });
          forced = 'tv';
        } else if (view === 'netflix') {
          titleEl.textContent = 'Netflix';
          subEl.textContent = 'Series on Netflix';
          data = await tmdb('/discover/tv', { sort_by: 'popularity.desc', with_networks: '213', with_genres: gid });
          forced = 'tv';
        } else {
          titleEl.textContent = 'Prime Video';
          subEl.textContent = 'Series on Prime Video';
          data = await tmdb('/discover/tv', { sort_by: 'popularity.desc', with_networks: '1024', with_genres: gid });
          forced = 'tv';
        }
        const items = (data.results || []).map((x) => normalizeItem(x, forced));
        if (!items.length) emptyEl.classList.remove('hidden');
        else items.forEach((it) => container.appendChild(buildPosterCard(it)));
      } catch {
        emptyEl.classList.remove('hidden');
        emptyEl.textContent = 'Could not load titles.';
      }
    };

    renderGenreChips('genre-chips', fetchAndRender);
    fetchAndRender(state.activeGenre);
  };

  // --- Search ---
  const renderRecentSearches = () => {
    const recent = getRecentSearches();
    const wrap = document.getElementById('recent-searches-wrap');
    const box = document.getElementById('recent-searches');
    box.innerHTML = '';
    if (!recent.length) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    recent.forEach((q) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'recent-chip';
      b.textContent = q;
      b.addEventListener('click', () => {
        document.getElementById('search-input').value = q;
        document.getElementById('search-clear').classList.remove('hidden');
        runSearch(q);
      });
      box.appendChild(b);
    });
  };

  const runSearch = async (query) => {
    const results = document.getElementById('search-results');
    const emptyEl = document.getElementById('search-empty');
    results.innerHTML = '';
    emptyEl.classList.add('hidden');
    const q = (query || '').trim();
    if (!q) return;
    try {
      const data = await tmdb('/search/multi', { query: q, include_adult: 'false' });
      const items = (data.results || [])
        .filter((x) => (x.media_type === 'movie' || x.media_type === 'tv'))
        .map((x) => normalizeItem(x))
        .slice(0, 30);
      if (!items.length) {
        emptyEl.classList.remove('hidden');
        return;
      }
      items.forEach((it) => results.appendChild(buildPosterCard(it)));
      const recent = [q, ...getRecentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
      setRecentSearches(recent);
      renderRecentSearches();
    } catch {
      emptyEl.classList.remove('hidden');
    }
  };

  const loadSearchByGenre = async (gid) => {
    const results = document.getElementById('search-results');
    const emptyEl = document.getElementById('search-empty');
    results.innerHTML = '';
    emptyEl.classList.add('hidden');
    try {
      const data = await tmdb('/discover/movie', { sort_by: 'popularity.desc', with_genres: gid });
      (data.results || []).map((x) => normalizeItem(x, 'movie')).slice(0, 24).forEach((it) => results.appendChild(buildPosterCard(it)));
    } catch {
      emptyEl.classList.remove('hidden');
    }
  };

  // --- Detail Modal ---
  const openDetail = async (item) => {
    state.activeDetail = item;
    document.getElementById('detail-modal').classList.remove('hidden');
    document.getElementById('detail-backdrop').src = item.backdrop_path ? `${IMG_W780}${item.backdrop_path}` : (item.poster_path ? `${IMG_W780}${item.poster_path}` : FALLBACK_POSTER);
    document.getElementById('detail-poster').src = item.poster_path ? `${IMG_W342}${item.poster_path}` : FALLBACK_POSTER;
    document.getElementById('detail-title').textContent = item.title;
    document.getElementById('detail-overview').textContent = item.overview || 'No description available.';
    document.getElementById('detail-tags').innerHTML = `
      <span class="badge badge-red">${item.media_type === 'tv' ? 'TV SHOW' : 'MOVIE'}</span>
      ${item.vote_average ? `<span class="badge badge-gold">★ ${item.vote_average.toFixed(1)}</span>` : ''}
      ${item.year ? `<span class="badge badge-dark">${escapeHtml(item.year)}</span>` : ''}
    `;
    document.getElementById('detail-genres').textContent = '';
    document.getElementById('detail-watch').href = getWatchUrl(item);
    document.getElementById('detail-seasons-wrap').classList.add('hidden');
    updateNextEpisodeButton(item);
    updateDetailActionButtons();

    try {
      const detail = await tmdb(`/${item.media_type}/${item.id}`);
      if (state.activeDetail && state.activeDetail.id === item.id) {
        const genres = (detail.genres || []).map((g) => g.name).join(' • ');
        document.getElementById('detail-genres').textContent = genres;
        if (detail.overview) document.getElementById('detail-overview').textContent = detail.overview;
        if (item.media_type === 'tv' && Array.isArray(detail.seasons) && detail.seasons.length) {
          setupSeasonPicker(item.id, detail.seasons.filter((s) => s.season_number > 0));
        }
      }
    } catch {}
  };

  const setupSeasonPicker = (tvId, seasons) => {
    if (!seasons.length) return;
    const wrap = document.getElementById('detail-seasons-wrap');
    const sel = document.getElementById('detail-season-select');
    wrap.classList.remove('hidden');
    sel.innerHTML = '';
    seasons.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = String(s.season_number);
      opt.textContent = s.name || `Season ${s.season_number}`;
      sel.appendChild(opt);
    });
    const loadSeason = async (sNum) => {
      const box = document.getElementById('detail-episodes');
      box.innerHTML = '<div class="ep-desc">Loading episodes…</div>';
      try {
        const sd = await tmdb(`/tv/${tvId}/season/${sNum}`);
        box.innerHTML = '';
        const prog = getShowCastProgress()[String(tvId)];
        (sd.episodes || []).forEach((ep) => {
          const isLast = prog && Number(prog.season) === Number(sNum) && Number(prog.episode) === Number(ep.episode_number);
          const row = document.createElement('div');
          row.className = `ep-row${isLast ? ' is-last-ep' : ''}`;
          row.innerHTML = `
            <div class="ep-num">${ep.episode_number}</div>
            <div class="ep-info">
              <div class="ep-name">${escapeHtml(ep.name || `Episode ${ep.episode_number}`)}${isLast ? ' • Last cast' : ''}</div>
              <div class="ep-desc">${escapeHtml(ep.overview || '')}</div>
            </div>
            <button class="ep-cast-btn" type="button">Cast</button>
          `;
          row.querySelector('.ep-cast-btn').addEventListener('click', (ev) => {
            ev.stopPropagation();
            openInWebVideoCaster(state.activeDetail, Number(sNum), Number(ep.episode_number));
            loadSeason(sNum);
          });
          box.appendChild(row);
        });
      } catch {
        box.innerHTML = '<div class="ep-desc">Could not load episodes.</div>';
      }
    };
    sel.onchange = () => loadSeason(sel.value);
    const savedProg = getShowCastProgress()[String(tvId)];
    const initialSeason = (savedProg && seasons.some((s) => Number(s.season_number) === Number(savedProg.season)))
      ? savedProg.season
      : seasons[seasons.length - 1].season_number;
    loadSeason(initialSeason);
    sel.value = String(initialSeason);
  };

  const updateDetailActionButtons = () => {
    if (!state.activeDetail) return;
    const k = itemKey(state.activeDetail);
    const inFav = getFavs().some((x) => itemKey(x) === k);
    const inWl = getWatchlist().some((x) => itemKey(x) === k);
    document.getElementById('detail-fav').textContent = inFav ? '★ Favorited' : '★ Favorite';
    document.getElementById('detail-watchlist').textContent = inWl ? '✓ Watchlist' : '+ Watchlist';
  };

  const toggleInList = (getter, setter, label) => {
    if (!state.activeDetail) return;
    const k = itemKey(state.activeDetail);
    let list = getter();
    if (list.some((x) => itemKey(x) === k)) {
      list = list.filter((x) => itemKey(x) !== k);
      showToast(`Removed from ${label}`);
    } else {
      list = [state.activeDetail, ...list];
      showToast(`Added to ${label}`);
    }
    setter(list);
    updateDetailActionButtons();
    renderPersonalShelves();
    if (state.view === 'favorites' || state.view === 'watchlist') loadGridView(state.view);
  };

  const markKeepWatching = (item) => {
    if (!item) return;
    const k = itemKey(item);
    const next = [item, ...getKeepWatching().filter((x) => itemKey(x) !== k)].slice(0, 15);
    setKeepWatching(next);
    renderPersonalShelves();
  };

  // --- Trailer ---
  const openTrailer = async (item) => {
    if (!item) return;
    try {
      const data = await tmdb(`/${item.media_type}/${item.id}/videos`);
      const vids = data.results || [];
      const pick = vids.find((v) => v.site === 'YouTube' && v.type === 'Trailer')
        || vids.find((v) => v.site === 'YouTube');
      if (!pick) {
        window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(item.title + ' trailer')}`, '_blank', 'noopener');
        return;
      }
      const wrap = document.getElementById('trailer-frame-wrap');
      wrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(pick.key)}?autoplay=1&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
      document.getElementById('trailer-modal').classList.remove('hidden');
    } catch {
      window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(item.title + ' trailer')}`, '_blank', 'noopener');
    }
  };

  const closeModal = (which) => {
    if (which === 'detail') document.getElementById('detail-modal').classList.add('hidden');
    if (which === 'trailer') {
      document.getElementById('trailer-modal').classList.add('hidden');
      document.getElementById('trailer-frame-wrap').innerHTML = '';
    }
  };

  const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // --- Event Wiring ---
  const wireEvents = () => {
    document.querySelectorAll('.cat-chip, .tab-btn').forEach((el) => {
      el.addEventListener('click', () => switchView(el.dataset.view));
    });
    document.getElementById('btn-logo-home').addEventListener('click', () => switchView('home'));
    document.getElementById('btn-open-search').addEventListener('click', () => switchView('search'));
    document.getElementById('btn-header-profile').addEventListener('click', () => {
      document.getElementById('profile-screen').classList.remove('hidden');
      document.getElementById('app-shell').classList.add('hidden');
    });

    document.getElementById('btn-add-profile').addEventListener('click', () => {
      const name = (prompt('New profile name:') || '').trim();
      if (!name) return;
      const avatars = DEFAULT_PROFILES.map((p) => p.avatar);
      const avatar = avatars[state.profiles.length % avatars.length];
      const next = { id: `p_${Date.now()}`, name, avatar };
      state.profiles.push(next);
      saveJSON('lmw_profiles_v2', state.profiles);
      renderProfileGrid();
      showToast(`Added ${name}`);
    });

    document.getElementById('hero-watch').addEventListener('click', () => {
      const item = state.heroItems[state.heroIndex];
      if (!item) return;
      markKeepWatching(item);
      copyTitleForSearch(item);
      window.open(getWatchUrl(item), '_blank', 'noopener');
    });
    document.getElementById('hero-trailer').addEventListener('click', () => openTrailer(state.heroItems[state.heroIndex]));
    document.getElementById('hero-info').addEventListener('click', () => {
      const item = state.heroItems[state.heroIndex];
      if (item) openDetail(item);
    });

    document.getElementById('detail-watch').addEventListener('click', () => {
      markKeepWatching(state.activeDetail);
      copyTitleForSearch(state.activeDetail);
    });
    document.getElementById('detail-cast-wvc').addEventListener('click', () => {
      openInWebVideoCaster(state.activeDetail);
    });
    document.getElementById('detail-trailer').addEventListener('click', () => openTrailer(state.activeDetail));
    document.getElementById('detail-fav').addEventListener('click', () => toggleInList(getFavs, setFavs, 'Favorites'));
    document.getElementById('detail-watchlist').addEventListener('click', () => toggleInList(getWatchlist, setWatchlist, 'Watchlist'));

    document.querySelectorAll('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', () => closeModal(el.dataset.closeModal));
    });

    const sInput = document.getElementById('search-input');
    const sClear = document.getElementById('search-clear');
    sInput.addEventListener('input', () => {
      const val = sInput.value;
      sClear.classList.toggle('hidden', !val);
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => runSearch(val), 320);
    });
    sClear.addEventListener('click', () => {
      sInput.value = '';
      sClear.classList.add('hidden');
      document.getElementById('search-results').innerHTML = '';
      document.getElementById('search-empty').classList.add('hidden');
      sInput.focus();
    });

    document.getElementById('btn-switch-profile').addEventListener('click', () => {
      document.getElementById('profile-screen').classList.remove('hidden');
      document.getElementById('app-shell').classList.add('hidden');
    });
    document.getElementById('btn-rename-profile').addEventListener('click', () => {
      if (!state.activeProfile) return;
      const next = (prompt('Rename profile:', state.activeProfile.name) || '').trim();
      if (!next) return;
      state.activeProfile.name = next;
      const idx = state.profiles.findIndex((p) => p.id === state.activeProfile.id);
      if (idx >= 0) state.profiles[idx].name = next;
      saveJSON('lmw_profiles_v2', state.profiles);
      renderProfileGrid();
      document.getElementById('settings-profile-label').textContent = `Signed in as ${next}`;
      showToast(`Renamed to ${next}`);
    });
    document.getElementById('btn-clear-kw').addEventListener('click', () => {
      setKeepWatching([]);
      renderPersonalShelves();
      showToast('Keep Watching cleared');
    });
    document.getElementById('btn-clear-recent').addEventListener('click', () => {
      setRecentSearches([]);
      renderRecentSearches();
      showToast('Recent searches cleared');
    });
  };

  // --- Service Worker ---
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  wireEvents();
  initProfiles();
})();
