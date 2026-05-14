// ========================================
// Veras Transcripts - Frontend Application
// ========================================

// State
const state = {
  videos: [],
  currentVideo: null,
  transcript: null,
  searchResults: [],
  currentSearchIndex: -1,
  currentPage: 'library',
  activeCategory: null,
  libraryPage: 1,
  libraryPageSize: 24,
};

// Transcript follow mode
let transcriptFollowMode = true;

// ========================================
// Navigation
// ========================================

function navigate(page, options = {}) {
  // Hide all pages
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));

  // Update nav buttons
  document.querySelectorAll('.nav-btn[data-page]').forEach(b => b.classList.remove('active'));

  // Show target page
  const pageEl = document.getElementById(`page-${page}`);
  if (pageEl) {
    pageEl.classList.add('active');
    state.currentPage = page;
  }

  const navBtn = document.querySelector(`.nav-btn[data-page="${page}"]`);
  if (navBtn) navBtn.classList.add('active');

  // Handle page-specific logic
  if (page === 'player' && options.videoId) {
    openVideo(options.videoId);
  }

  // Update hash
  window.location.hash = page;
}

// Handle browser back/forward
window.addEventListener('hashchange', () => {
  const hash = window.location.hash.slice(1) || 'library';
  if (hash === 'player') {
    navigate('player');
  } else {
    navigate(hash);
  }
});

// ========================================
// Data Loading
// ========================================

async function loadVideos() {
  try {
    const res = await fetch('/api/videos');
    state.videos = await res.json();
    document.getElementById('video-count').textContent = `${state.videos.length} videos`;
  } catch (e) {
    console.error('Failed to load videos:', e);
    document.getElementById('video-count').textContent = 'Error loading';
  }
}

async function loadCategories() {
  try {
    const res = await fetch('/api/categories');
    const categories = await res.json();

    // Build category nav
    const list = document.getElementById('category-list');
    list.innerHTML = '';

    // "All" option
    const allItem = document.createElement('div');
    allItem.className = 'category-item';
    allItem.dataset.category = '';
    allItem.innerHTML = `
      <span class="category-dot"></span>
      All Videos
      <span class="category-count">${state.videos.length}</span>
    `;
    allItem.onclick = () => selectCategory('');
    list.appendChild(allItem);

    for (const [cat, subs] of Object.entries(categories)) {
      const count = state.videos.filter(v => v.category === cat).length;
      const item = document.createElement('div');
      item.className = 'category-item';
      item.dataset.category = cat;
      item.innerHTML = `
        <span class="category-dot"></span>
        ${escapeHtml(cat)}
        <span class="category-count">${count}</span>
      `;
      item.onclick = () => selectCategory(cat);
      list.appendChild(item);

      // Subcategories
      for (const sub of subs) {
        const subCount = state.videos.filter(v => v.category === cat && v.subcategory === sub).length;
        const subItem = document.createElement('div');
        subItem.className = 'category-item';
        subItem.style.paddingLeft = '28px';
        subItem.dataset.category = cat;
        subItem.dataset.subcategory = sub;
        subItem.innerHTML = `
          <span class="category-dot" style="opacity:0.4"></span>
          ${escapeHtml(sub)}
          <span class="category-count">${subCount}</span>
        `;
        subItem.onclick = () => selectCategory(cat, sub);
        list.appendChild(subItem);
      }
    }

    // Populate global search category filter
    const filter = document.getElementById('global-category-filter');
    if (filter) {
      for (const cat of Object.keys(categories)) {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        filter.appendChild(opt);
      }
    }
  } catch (e) {
    console.error('Failed to load categories:', e);
  }
}

function selectCategory(cat, sub) {
  state.activeCategory = { category: cat, subcategory: sub || '' };

  // Update active state in sidebar
  document.querySelectorAll('.category-item').forEach(item => {
    item.classList.toggle('active',
      item.dataset.category === cat && (sub ? item.dataset.subcategory === sub : !sub)
    );
  });

  // Navigate to library and filter
  navigate('library');
  filterLibrary();
}

// ========================================
// Library Page
// ========================================

function renderLibrary(videos) {
  const grid = document.getElementById('library-grid');
  if (!videos.length) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1;">
        <div class="empty-icon">&#128193;</div>
        <h2>No Videos Found</h2>
        <p>Try adjusting your filter or search terms.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = videos.map((v, i) => {
    const thumbUrl = v.has_thumbnail ? `/thumbnail/${v.id}` : '';
    const durationStr = v.duration ? formatDuration(v.duration) : '';

    return `
      <div class="video-card fade-in" style="animation-delay:${Math.min(i * 30, 300)}ms"
           onclick="openVideo('${escapeAttr(v.id)}')">
        <div class="card-thumb">
          ${thumbUrl
            ? `<img src="${thumbUrl}" alt="${escapeAttr(v.name)}" loading="lazy">`
            : `<div class="no-thumb">&#9654;</div>`
          }
          <div class="play-overlay">
            <div class="play-overlay-icon">&#9654;</div>
          </div>
          ${durationStr ? `<span class="card-duration">${durationStr}</span>` : ''}
        </div>
        <div class="card-body">
          <div class="card-title">${escapeHtml(v.name)}</div>
          ${v.text_preview ? `<div class="card-preview">${escapeHtml(v.text_preview)}</div>` : ''}
          <div class="card-tags">
            <span class="tag tag-category">${escapeHtml(v.category)}</span>
            ${v.subcategory ? `<span class="tag">${escapeHtml(v.subcategory)}</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function filterLibrary() {
  const filterText = (document.getElementById('library-filter')?.value || '').toLowerCase();
  const sortBy = document.getElementById('library-sort')?.value || 'name';

  let filtered = [...state.videos];

  // Category filter
  if (state.activeCategory?.category) {
    filtered = filtered.filter(v => v.category === state.activeCategory.category);
    if (state.activeCategory.subcategory) {
      filtered = filtered.filter(v => v.subcategory === state.activeCategory.subcategory);
    }
  }

  // Text filter
  if (filterText) {
    filtered = filtered.filter(v =>
      v.name.toLowerCase().includes(filterText) ||
      v.category.toLowerCase().includes(filterText) ||
      (v.text_preview && v.text_preview.toLowerCase().includes(filterText))
    );
  }

  // Sort
  switch (sortBy) {
    case 'name':
      filtered.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'duration':
      filtered.sort((a, b) => (b.duration || 0) - (a.duration || 0));
      break;
    case 'category':
      filtered.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
      break;
  }

  // Reset to page 1 when filter changes
  state.libraryPage = 1;
  renderLibraryPaged(filtered);
}

function renderLibraryPaged(filtered) {
  const pageSize = state.libraryPageSize;
  const totalPages = Math.ceil(filtered.length / pageSize);
  const start = (state.libraryPage - 1) * pageSize;
  const end = start + pageSize;
  const pageVideos = filtered.slice(start, end);

  renderLibrary(pageVideos);
  renderPagination(filtered.length, totalPages);
}

function renderPagination(totalItems, totalPages) {
  const paginationEl = document.getElementById('library-pagination');
  if (!paginationEl) return;

  if (totalPages <= 1) {
    paginationEl.classList.add('hidden');
    return;
  }

  paginationEl.classList.remove('hidden');
  let html = '';

  // Previous button
  html += `<button class="pagination-btn" onclick="goToLibraryPage(${state.libraryPage - 1})" ${state.libraryPage === 1 ? 'disabled' : ''}>&#9664; Prev</button>`;

  // Page info and buttons
  html += `<span class="pagination-info">Page ${state.libraryPage} of ${totalPages} (${totalItems} videos)</span>`;

  // Generate page numbers with ellipsis
  const pages = getPageNumbers(state.libraryPage, totalPages);
  for (const p of pages) {
    if (p === '...') {
      html += `<span class="pagination-info">...</span>`;
    } else {
      html += `<button class="pagination-btn ${p === state.libraryPage ? 'active' : ''}" onclick="goToLibraryPage(${p})">${p}</button>`;
    }
  }

  // Next button
  html += `<button class="pagination-btn" onclick="goToLibraryPage(${state.libraryPage + 1})" ${state.libraryPage === totalPages ? 'disabled' : ''}>Next &#9654;</button>`;

  paginationEl.innerHTML = html;
}

function getPageNumbers(current, total) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);

  const pages = [];
  if (current <= 4) {
    for (let i = 1; i <= 5; i++) pages.push(i);
    pages.push('...');
    pages.push(total);
  } else if (current >= total - 3) {
    pages.push(1);
    pages.push('...');
    for (let i = total - 4; i <= total; i++) pages.push(i);
  } else {
    pages.push(1);
    pages.push('...');
    for (let i = current - 1; i <= current + 1; i++) pages.push(i);
    pages.push('...');
    pages.push(total);
  }
  return pages;
}

goToLibraryPage = function(page) {
  // Re-run filter to get the current filtered list
  const filterText = (document.getElementById('library-filter')?.value || '').toLowerCase();
  const sortBy = document.getElementById('library-sort')?.value || 'name';

  let filtered = [...state.videos];

  if (state.activeCategory?.category) {
    filtered = filtered.filter(v => v.category === state.activeCategory.category);
    if (state.activeCategory.subcategory) {
      filtered = filtered.filter(v => v.subcategory === state.activeCategory.subcategory);
    }
  }

  if (filterText) {
    filtered = filtered.filter(v =>
      v.name.toLowerCase().includes(filterText) ||
      v.category.toLowerCase().includes(filterText) ||
      (v.text_preview && v.text_preview.toLowerCase().includes(filterText))
    );
  }

  switch (sortBy) {
    case 'name':
      filtered.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'duration':
      filtered.sort((a, b) => (b.duration || 0) - (a.duration || 0));
      break;
    case 'category':
      filtered.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
      break;
  }

  const totalPages = Math.ceil(filtered.length / state.libraryPageSize);
  state.libraryPage = Math.max(1, Math.min(page, totalPages));
  renderLibraryPaged(filtered);

  // Scroll to top of grid
  document.getElementById('library-grid').scrollTo({ top: 0, behavior: 'smooth' });
}

// ========================================
// Player Page
// ========================================

async function openVideo(videoId) {
  navigate('player');

  const video = state.videos.find(v => v.id === videoId);
  if (!video) return;

  state.currentVideo = video;

  // Show player container
  document.getElementById('player-empty').classList.add('hidden');
  document.getElementById('player-container').classList.remove('hidden');

  // Set video source and reset to beginning
  const player = document.getElementById('video-player');
  player.src = `/video/${videoId}`;
  player.load();
  player.onloadedmetadata = () => {
    player.currentTime = 0;
  };

  // Update info
  document.getElementById('video-title').textContent = video.name;
  document.getElementById('video-duration').textContent = video.duration ? formatDuration(video.duration) : '';
  document.getElementById('video-category').textContent = video.category;
  document.getElementById('video-subcategory').textContent = video.subcategory || '';

  // Load transcript
  if (video.has_transcript) {
    try {
      const res = await fetch(`/api/videos/${encodeURI(videoId)}`);
      const data = await res.json();
      state.transcript = data.transcript;
      renderTranscript();
    } catch (e) {
      console.error('Failed to load transcript:', e);
      state.transcript = null;
      document.getElementById('transcript-content').innerHTML =
        '<div class="loading-spinner"><p>Failed to load transcript</p></div>';
    }
  } else {
    state.transcript = null;
    document.getElementById('transcript-content').innerHTML =
      '<div class="empty-state"><p>No transcript available for this video.</p></div>';
  }

  // Reset search
  document.getElementById('transcript-search').value = '';
  document.getElementById('transcript-search-results').classList.add('hidden');
  state.searchResults = [];
  state.currentSearchIndex = -1;

  // Set up video time update listener
  player.ontimeupdate = onVideoTimeUpdate;

  // Load thumbnail as poster
  if (video.has_thumbnail) {
    player.poster = `/thumbnail/${videoId}`;
  }
}

// Open a video and seek to a specific time (for search results)
openVideoAt = function(videoId, seekTime) {
  navigate('player');

  const video = state.videos.find(v => v.id === videoId);
  if (!video) return;

  state.currentVideo = video;

  // Show player container
  document.getElementById('player-empty').classList.add('hidden');
  document.getElementById('player-container').classList.remove('hidden');

  // Set video source
  const player = document.getElementById('video-player');
  player.src = `/video/${videoId}`;
  player.load();

  // When metadata is loaded, seek to the target time
  player.oncanplaythrough = () => {
    player.currentTime = seekTime;
    player.play().catch(() => {});
  };

  // Update info
  document.getElementById('video-title').textContent = video.name;
  document.getElementById('video-duration').textContent = video.duration ? formatDuration(video.duration) : '';
  document.getElementById('video-category').textContent = video.category;
  document.getElementById('video-subcategory').textContent = video.subcategory || '';

  // Load transcript
  if (video.has_transcript) {
    fetch(`/api/videos/${encodeURI(videoId)}`).then(res => res.json()).then(data => {
      state.transcript = data.transcript;
      renderTranscript();

      // Highlight the segment closest to seekTime
      if (seekTime >= 0 && data.transcript && data.transcript.segments) {
        let closestSeg = -1;
        for (let i = 0; i < data.transcript.segments.length; i++) {
          const seg = data.transcript.segments[i];
          if (seg.start <= seekTime && seg.end >= seekTime) {
            closestSeg = i;
            break;
          }
        }
        if (closestSeg >= 0) {
          lastHighlightedSegment = closestSeg;
          const segEl = document.querySelector(`.transcript-segment[data-segment="${closestSeg}"]`);
          if (segEl) {
            segEl.classList.add('active');
            segEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    }).catch(e => {
      console.error('Failed to load transcript:', e);
      state.transcript = null;
      document.getElementById('transcript-content').innerHTML =
        '<div class="loading-spinner"><p>Failed to load transcript</p></div>';
    });
  } else {
    state.transcript = null;
    document.getElementById('transcript-content').innerHTML =
      '<div class="empty-state"><p>No transcript available for this video.</p></div>';
  }

  // Reset search
  document.getElementById('transcript-search').value = '';
  document.getElementById('transcript-search-results').classList.add('hidden');
  state.searchResults = [];
  state.currentSearchIndex = -1;

  // Set up video time update listener
  player.ontimeupdate = onVideoTimeUpdate;

  // Load thumbnail as poster
  if (video.has_thumbnail) {
    player.poster = `/thumbnail/${videoId}`;
  }
}

// ========================================
// Transcript Rendering
// ========================================

function renderTranscript() {
  if (!state.transcript) return;

  const container = document.getElementById('transcript-content');
  const segments = state.transcript.segments || [];

  container.innerHTML = segments.map((seg, i) => `
    <div class="transcript-segment" data-segment="${i}" data-start="${seg.start}" data-end="${seg.end}"
         onclick="seekToVideo(${seg.start})">
      <span class="seg-time" onclick="event.stopPropagation(); seekToVideo(${seg.start})">${formatTime(seg.start)}</span>
      <span class="seg-text">${escapeHtml(seg.text)}</span>
    </div>
  `).join('');
}

let lastHighlightedSegment = -1;

function onVideoTimeUpdate() {
  const player = document.getElementById('video-player');
  const currentTime = player.currentTime;
  if (!state.transcript) return;

  // Find the current segment
  const segments = state.transcript.segments || [];
  let currentSegment = -1;
  for (let i = 0; i < segments.length; i++) {
    if (currentTime >= segments[i].start && currentTime < segments[i].end) {
      currentSegment = i;
      break;
    }
  }

  // Highlight current segment
  if (currentSegment !== lastHighlightedSegment) {
    // Remove old highlight
    const oldEl = document.querySelector('.transcript-segment.active');
    if (oldEl) oldEl.classList.remove('active');

    lastHighlightedSegment = currentSegment;

    // Add new highlight
    if (currentSegment >= 0) {
      const newEl = document.querySelector(`.transcript-segment[data-segment="${currentSegment}"]`);
      if (newEl) {
        newEl.classList.add('active');
        // Auto-scroll to keep active segment visible (only when follow mode is on)
        if (transcriptFollowMode) {
          const container = document.getElementById('transcript-content');
          const rect = newEl.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          if (rect.bottom > containerRect.bottom || rect.top < containerRect.top) {
            newEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    }
  }
}

function seekToVideo(time) {
  const player = document.getElementById('video-player');
  player.currentTime = time;
  player.play().catch(() => {});
}

// ========================================
// Transcript Search
// ========================================

function searchTranscript() {
  const query = document.getElementById('transcript-search').value.trim().toLowerCase();
  const resultsContainer = document.getElementById('transcript-search-results');

  if (!query || !state.transcript) {
    resultsContainer.classList.add('hidden');
    state.searchResults = [];
    // Remove highlights from transcript
    document.querySelectorAll('.transcript-segment').forEach(el => {
      el.classList.remove('highlight');
      const textEl = el.querySelector('.seg-text');
      if (textEl) textEl.innerHTML = escapeHtml(state.transcript.segments[el.dataset.segment]?.text || '');
    });
    return;
  }

  const segments = state.transcript.segments || [];
  state.searchResults = [];

  segments.forEach((seg, i) => {
    if (seg.text.toLowerCase().includes(query)) {
      state.searchResults.push({ index: i, segment: seg });
    }
  });

  if (!state.searchResults.length) {
    resultsContainer.classList.add('hidden');
    return;
  }

  state.currentSearchIndex = 0;
  resultsContainer.classList.remove('hidden');
  renderSearchResults(query);

  // Highlight matching segments in transcript
  document.querySelectorAll('.transcript-segment').forEach(el => {
    const segIdx = parseInt(el.dataset.segment);
    const seg = segments[segIdx];
    const textEl = el.querySelector('.seg-text');
    if (seg.text.toLowerCase().includes(query)) {
      el.classList.add('highlight');
      textEl.innerHTML = highlightText(seg.text, query);
    } else {
      el.classList.remove('highlight');
      textEl.innerHTML = escapeHtml(seg.text);
    }
  });
}

function renderSearchResults(query) {
  const countEl = document.getElementById('search-result-count');
  const currentEl = document.getElementById('search-current');
  const listEl = document.getElementById('search-results-list');

  countEl.textContent = `${state.searchResults.length} match${state.searchResults.length !== 1 ? 'es' : ''}`;
  currentEl.textContent = `${state.currentSearchIndex + 1}/${state.searchResults.length}`;

  listEl.innerHTML = state.searchResults.map((r, i) => `
    <div class="search-results-list-item ${i === state.currentSearchIndex ? 'current' : ''}"
         onclick="goToSearchResult(${i})">
      <span class="sr-time">${formatTime(r.segment.start)}</span>
      <span class="sr-text">${highlightText(r.segment.text, query)}</span>
    </div>
  `).join('');
}

function goToSearchResult(index) {
  if (!state.searchResults.length) return;

  let targetIndex = state.currentSearchIndex + index;
  if (targetIndex < 0) targetIndex = state.searchResults.length - 1;
  if (targetIndex >= state.searchResults.length) targetIndex = 0;

  state.currentSearchIndex = targetIndex;
  const result = state.searchResults[targetIndex];

  // Seek video
  seekToVideo(result.segment.start);

  // Highlight in transcript
  document.querySelectorAll('.transcript-segment').forEach(el => el.classList.remove('active'));
  const segEl = document.querySelector(`.transcript-segment[data-segment="${result.index}"]`);
  if (segEl) {
    segEl.classList.add('active');
    segEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // Update results list
  const query = document.getElementById('transcript-search').value.trim().toLowerCase();
  renderSearchResults(query);
}

function playTranscript() {
  const player = document.getElementById('video-player');

  if (player.paused) {
    player.play().catch(() => {});
  }
}

toggleTranscriptScroll = function() {
  transcriptFollowMode = !transcriptFollowMode;
  const btn = document.getElementById('transcript-scroll-btn');
  if (btn) {
    btn.classList.toggle('active', transcriptFollowMode);
    btn.title = transcriptFollowMode ? 'Scroll following is ON (click to disable)' : 'Scroll following is OFF (click to enable)';
  }
}

// ========================================
// Global Search
// ========================================

let globalSearchTimeout = null;

function debounceGlobalSearch() {
  clearTimeout(globalSearchTimeout);
  globalSearchTimeout = setTimeout(globalSearch, 400);
}

async function globalSearch() {
  const query = document.getElementById('global-search').value.trim().toLowerCase();
  const categoryFilter = document.getElementById('global-category-filter').value;
  const container = document.getElementById('global-search-results');

  if (!query) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">&#128269;</div>
        <h2>Search All Transcripts</h2>
        <p>Enter keywords to search across all video transcripts.</p>
      </div>
    `;
    return;
  }

  // Show loading
  container.innerHTML = `
    <div class="loading-spinner">
      <div class="spinner"></div>
      <span>Searching transcripts...</span>
    </div>
  `;

  // Single server-side search — no need to fetch 52 transcripts individually
  const params = new URLSearchParams({ q: query });
  if (categoryFilter) params.append('category', categoryFilter);

  try {
    const res = await fetch(`/api/search?${params}`);
    const results = await res.json();

    if (!results.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">&#128269;</div>
          <h2>No Results</h2>
          <p>No transcripts match "${escapeHtml(query)}". Try different keywords.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = results.map(r => `
      <div class="global-result-card fade-in">
        <div class="gr-header" onclick="openVideoAt('${escapeAttr(r.video_id)}', 0)">
          <span class="gr-title">${escapeHtml(r.name)}</span>
          <span class="gr-video-id">${escapeHtml(r.category)}${r.subcategory ? ' / ' + escapeHtml(r.subcategory) : ''} — ${r.match_count} match${r.match_count !== 1 ? 'es' : ''}</span>
        </div>
        <div class="gr-snippets">
          ${r.snippets.map(s => `
            <div class="gr-snippet" onclick="openVideoAt('${escapeAttr(r.video_id)}', ${s.start})">
              <span class="gr-time">${formatTime(s.start)}</span>
              <span>${highlightText(s.text, query)}</span>
            </div>
          `).join('')}
          ${r.match_count > 10 ? `<div style="font-size:12px;color:var(--text-muted);padding:4px 10px;">+${r.match_count - 10} more matches</div>` : ''}
        </div>
      </div>
    `).join('');
  } catch (e) {
    console.error('Search failed:', e);
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">&#9888;</div>
        <h2>Search Failed</h2>
        <p>Could not complete search. Try again.</p>
      </div>
    `;
  }
}


// ========================================
// Utility Functions
// ========================================

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str.replace(/'/g, "\\'").replace(/"/g, '\\"');
}

function formatDuration(seconds) {
  if (!seconds || seconds < 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatTime(seconds) {
  return formatDuration(seconds);
}

function highlightText(text, query) {
  const escaped = escapeHtml(text);
  const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${safeQuery})`, 'gi');
  return escaped.replace(regex, '<mark>$1</mark>');
}

// ========================================
// Initialize
// ========================================

async function init() {
  // Show loading state
  document.getElementById('library-grid').innerHTML = `
    <div class="loading-spinner" style="grid-column: 1/-1;">
      <div class="spinner"></div>
      <span>Loading videos...</span>
    </div>
  `;

  // Load data
  await loadVideos();
  await loadCategories();

  // Render library with pagination
  renderLibraryPaged(state.videos);

  // Preload thumbnails lazily (they're already lazy-loaded via img loading="lazy")

  // Handle initial hash
  const hash = window.location.hash.slice(1);
  if (hash && hash !== 'library') {
    if (hash === 'player') {
      navigate('player');
    } else if (hash === 'search') {
      navigate('search');
    }
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Ctrl/Cmd + K for global search
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      navigate('search');
      setTimeout(() => document.getElementById('global-search').focus(), 100);
    }
    // Escape to go back to library
    if (e.key === 'Escape' && state.currentPage === 'player') {
      navigate('library');
    }
  });
}

// Start the app
init();
