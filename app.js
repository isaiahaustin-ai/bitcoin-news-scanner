const API = 'http://localhost:3001/api';
let allNews = [];
let trending = [];
let currentSort = 'recent';
let feedbackGiven = JSON.parse(localStorage.getItem('feedbackGiven') || '{}');

// International markets state
let internationalNews = [];
let currentRegion = 'all';

// Keywords that indicate urgency/importance
const URGENT_KEYWORDS = ['breaking', 'just in', 'alert', 'urgent', 'crash', 'plunge', 'surge', 'soar', 'hack', 'exploit', 'sec ', 'lawsuit', 'ban', 'arrest'];
const HOT_KEYWORDS = ['etf', 'blackrock', 'fidelity', 'saylor', 'microstrategy', 'trump', 'musk', 'billion', 'million', 'whale', 'record', 'ath', 'institutional', 'el salvador', 'strategic reserve'];
const BULLISH_KEYWORDS = ['bullish', 'rally', 'pump', 'moon', 'breakout', 'buy', 'accumulate', 'inflow', 'adoption', 'approved'];
const BEARISH_KEYWORDS = ['bearish', 'dump', 'crash', 'sell', 'selloff', 'outflow', 'rejection', 'denied', 'ban'];
const WHALE_KEYWORDS = ['whale', 'transfer', 'moved', 'wallet', 'dormant'];

function analyzeUrgency(item) {
  const text = `${item.title} ${item.content}`.toLowerCase();
  let score = 0;
  let emoji = '';

  if (URGENT_KEYWORDS.some(k => text.includes(k))) { score += 3; emoji = '🚨'; }
  if (HOT_KEYWORDS.some(k => text.includes(k))) { score += 2; if (!emoji) emoji = '🔥'; }

  const bullish = BULLISH_KEYWORDS.filter(k => text.includes(k)).length;
  const bearish = BEARISH_KEYWORDS.filter(k => text.includes(k)).length;
  if (bullish > bearish && bullish >= 2) { score += 1; if (!emoji) emoji = '📈'; }
  else if (bearish > bullish && bearish >= 2) { score += 1; if (!emoji) emoji = '📉'; }

  if (WHALE_KEYWORDS.some(k => text.includes(k))) { score += 1; if (!emoji) emoji = '🐋'; }
  if (text.match(/\$\d+[,\d]*k?\b/) || text.includes('price')) { if (!emoji) emoji = '💰'; }
  if (text.includes('sec') || text.includes('regulation')) { if (!emoji) emoji = '⚖️'; }
  if (text.includes('mining') || text.includes('hashrate')) { if (!emoji) emoji = '⛏️'; }
  if (!emoji) emoji = item.sourceType === 'twitter' ? '🐦' : '📰';

  return { score, emoji };
}

function generateSummary(item) {
  let summary = item.content || item.title;
  if (summary === item.title) return '';
  if (summary.length > 180) summary = summary.substring(0, 180).trim() + '...';
  return summary;
}

function setSort(type) {
  currentSort = type;
  const sortTypes = ['recent', 'hot', 'twitter', 'facebook', 'instagram'];
  const sortIds = ['sortRecent', 'sortHot', 'sortTwitter', 'sortFacebook', 'sortInstagram'];
  sortIds.forEach((id, i) => {
    const el = document.getElementById(id);
    if (type === sortTypes[i]) {
      el.className = 'sort-btn active px-4 py-2 rounded-lg text-sm font-medium text-white';
    } else {
      el.className = 'sort-btn px-4 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white';
    }
  });
  renderNews();
}

async function sendFeedback(itemId, type) {
  try {
    await fetch(`${API}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, type })
    });
    feedbackGiven[itemId] = type;
    localStorage.setItem('feedbackGiven', JSON.stringify(feedbackGiven));
    renderNews();
  } catch (e) {
    console.error('Feedback error:', e);
  }
}

async function fetchNews() {
  try {
    const [newsRes, trendingRes] = await Promise.all([
      fetch(`${API}/news`),
      fetch(`${API}/trending`)
    ]);
    allNews = await newsRes.json();
    allNews = allNews.map(item => ({
      ...item,
      urgency: analyzeUrgency(item)
    }));
    trending = await trendingRes.json();
    document.getElementById('lastUpdated').textContent = 'Just now';
    renderNews();
    renderTrending();
  } catch (e) {
    document.getElementById('newsFeed').innerHTML = `
      <div class="text-center py-16">
        <div class="text-6xl mb-4">⚠️</div>
        <h3 class="text-xl font-semibold mb-2">Cannot connect to server</h3>
        <p class="text-gray-400">Make sure the server is running on localhost:3001</p>
        <button onclick="fetchNews()" class="mt-4 px-4 py-2 bg-bitcoin-orange rounded-lg">Retry</button>
      </div>`;
  }
}

function filterNews() { renderNews(); }

function renderNews() {
  const search = document.getElementById('searchInput').value.toLowerCase();

  let filtered = allNews.filter(item => {
    if (search && !`${item.title} ${item.content}`.toLowerCase().includes(search)) return false;
    return true;
  });

  // Sort
  if (currentSort === 'hot') {
    filtered.sort((a, b) => (b.urgency?.score || 0) - (a.urgency?.score || 0));
  } else if (currentSort === 'twitter') {
    filtered.sort((a, b) => (b.socialScores?.twitter || 0) - (a.socialScores?.twitter || 0));
  } else if (currentSort === 'facebook') {
    filtered.sort((a, b) => (b.socialScores?.facebook || 0) - (a.socialScores?.facebook || 0));
  } else if (currentSort === 'instagram') {
    filtered.sort((a, b) => (b.socialScores?.instagram || 0) - (a.socialScores?.instagram || 0));
  } else {
    filtered.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  }

  document.getElementById('itemCount').textContent = `${filtered.length} items`;

  if (filtered.length === 0) {
    document.getElementById('newsFeed').innerHTML = `
      <div class="text-center py-16">
        <div class="text-6xl mb-4">📭</div>
        <h3 class="text-xl font-semibold mb-2">No news found</h3>
        <p class="text-gray-400">Try adjusting your filters</p>
      </div>`;
    return;
  }

  document.getElementById('newsFeed').innerHTML = filtered.map(item => {
    const { emoji, score } = item.urgency || { emoji: '📰', score: 0 };
    const summary = generateSummary(item);
    const isHot = score >= 3;
    const isWarm = score >= 2;
    const isTelegram = item.sourceType === 'telegram';
    const feedback = feedbackGiven[item.id];

    return `
    <article class="news-card ${isHot ? 'is-hot' : ''} rounded-2xl border ${isHot ? 'border-bitcoin-orange/30' : isWarm ? 'border-yellow-500/20' : 'border-dark-600/50'} p-5">
      <div class="flex items-start justify-between gap-4 mb-3">
        <div class="flex items-center gap-3 flex-wrap">
          <span class="text-2xl">${emoji}</span>
          <span class="badge ${isTelegram ? 'bg-sky-500/15 text-sky-400 border border-sky-500/20' : 'bg-purple-500/15 text-purple-400 border border-purple-500/20'}">
            ${escapeHtml(item.source)}
          </span>
          <span class="text-xs text-gray-500 font-medium">${timeAgo(item.publishedAt)}</span>
        </div>
        <div class="flex items-center gap-3">
          ${isHot ? '<span class="badge badge-hot animate-pulse">🔥 HOT</span>' : ''}
          <div class="flex gap-1.5 text-xs score-tooltip">
            <span class="badge bg-sky-500/15 text-sky-400 border border-sky-500/20">𝕏 ${item.socialScores?.twitter || '--'}</span>
            <span class="badge bg-blue-500/15 text-blue-400 border border-blue-500/20">f ${item.socialScores?.facebook || '--'}</span>
            <span class="badge bg-pink-500/15 text-pink-400 border border-pink-500/20">📷 ${item.socialScores?.instagram || '--'}</span>
            <div class="tooltip-content text-left">
              <div class="text-sm font-semibold text-white mb-3">Score Breakdown</div>
              <div class="mb-3 pb-3 border-b border-dark-600">
                <div class="text-sky-400 font-semibold mb-1.5">𝕏 Twitter: ${item.socialScores?.twitter || 0}</div>
                <div class="text-gray-400 text-xs leading-relaxed">${(item.socialScores?.reasons?.twitter || ['Base: 50']).join('<br>')}</div>
              </div>
              <div class="mb-3 pb-3 border-b border-dark-600">
                <div class="text-blue-400 font-semibold mb-1.5">f Facebook: ${item.socialScores?.facebook || 0}</div>
                <div class="text-gray-400 text-xs leading-relaxed">${(item.socialScores?.reasons?.facebook || ['Base: 50']).join('<br>')}</div>
              </div>
              <div>
                <div class="text-pink-400 font-semibold mb-1.5">📷 Instagram: ${item.socialScores?.instagram || 0}</div>
                <div class="text-gray-400 text-xs leading-relaxed">${(item.socialScores?.reasons?.instagram || ['Base: 50']).join('<br>')}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <h3 class="font-semibold text-white mb-2 leading-snug text-[15px]">${escapeHtml(item.title)}</h3>
      ${summary ? `<p class="text-sm text-gray-400 mb-4 leading-relaxed">${escapeHtml(summary)}</p>` : ''}

      <div class="flex items-center justify-between pt-4 border-t border-dark-600/50">
        <div class="flex items-center gap-2">
          <a href="${item.link}" target="_blank" class="btn-secondary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-bitcoin-orange hover:text-bitcoin-light">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
            ${isTelegram ? 'View' : 'Read'}
          </a>
          <button onclick="generateCaption('${item.id}')" class="btn-secondary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            Caption
          </button>
        </div>

        <div class="flex items-center gap-1">
          <button onclick="sendFeedback('${item.id}', 'like')" class="feedback-btn p-2.5 rounded-lg hover:bg-dark-600 ${feedback === 'like' ? 'active-like' : 'text-gray-500'}" title="More like this">
            <svg class="w-4 h-4" fill="${feedback === 'like' ? 'currentColor' : 'none'}" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5"/></svg>
          </button>
          <button onclick="sendFeedback('${item.id}', 'dislike')" class="feedback-btn p-2.5 rounded-lg hover:bg-dark-600 ${feedback === 'dislike' ? 'active-dislike' : 'text-gray-500'}" title="Less like this">
            <svg class="w-4 h-4" fill="${feedback === 'dislike' ? 'currentColor' : 'none'}" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14H5.236a2 2 0 01-1.789-2.894l3.5-7A2 2 0 018.736 3h4.018c.163 0 .326.02.485.06L17 4m-7 10v2a2 2 0 002 2h.095c.5 0 .905-.405.905-.905 0-.714.211-1.412.608-2.006L17 13V4m-7 10h2m5-10h2a2 2 0 012 2v6a2 2 0 01-2 2h-2.5"/></svg>
          </button>
        </div>
      </div>
    </article>
  `}).join('');
}

function renderTrending() {
  if (trending.length === 0) {
    document.getElementById('trendingList').innerHTML = `
      <div class="text-center py-8">
        <div class="text-3xl mb-3 opacity-50">📊</div>
        <p class="text-sm text-gray-500">No trending keywords yet</p>
      </div>
    `;
    return;
  }
  document.getElementById('trendingList').innerHTML = trending.map((k, i) => `
    <button onclick="searchKeyword('${encodeURIComponent(k.keyword)}')" class="trending-item w-full text-left p-4 rounded-xl bg-dark-700/50">
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-2">
          ${k.isEmerging ? '<span class="text-lg">🚀</span>' : `<span class="text-xs font-bold text-gray-600">#${i + 1}</span>`}
          <span class="font-semibold text-white">${escapeHtml(k.keyword)}</span>
        </div>
        <span class="badge bg-bitcoin-orange/15 text-bitcoin-orange border border-bitcoin-orange/20">${k.count4hr}</span>
      </div>
      <div class="text-xs text-gray-500 truncate">${k.mentionedBy.slice(0, 2).join(' • ')}</div>
    </button>
  `).join('');
}

function searchKeyword(encodedKw) {
  document.getElementById('searchInput').value = decodeURIComponent(encodedKw);
  filterNews();
}

function timeAgo(date) {
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.floor(s/60) + 'm ago';
  if (s < 86400) return Math.floor(s/3600) + 'h ago';
  return Math.floor(s/86400) + 'd ago';
}

function escapeHtml(t) {
  return t?.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;') || '';
}

// Settings
function openSettings() {
  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.add('hidden');
}

async function saveSettings() {
  const key = document.getElementById('apiKeyInput').value;
  if (key) {
    try {
      await fetch(`${API}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ anthropicApiKey: key })
      });
      localStorage.setItem('hasApiKey', 'true');
      closeSettings();
    } catch (e) {
      alert('Failed to save settings');
    }
  }
}

// Caption Builder
let currentCaptionItemId = null;
let currentArticleLink = null;
let currentPlatform = 'twitter';

const platformConfig = {
  twitter: { limit: 280, color: 'sky', tips: 'Keep under 180 chars, use BREAKING/JUST IN, include numbers, NO questions' },
  facebook: { limit: 500, color: 'blue', tips: 'Under 120 chars ideal, minimal emojis, human interest angle, ALL CAPS for emphasis' },
  instagram: { limit: 2200, color: 'pink', tips: 'Under 100 chars ideal, USE EMOJIS 🔥📈💰, ALL CAPS, visual/milestone focused' }
};

function switchPlatform(platform) {
  currentPlatform = platform;

  // Update tabs
  ['twitter', 'facebook', 'instagram'].forEach(p => {
    const tab = document.getElementById(`tab${p.charAt(0).toUpperCase() + p.slice(1)}`);
    const cfg = platformConfig[p];
    if (p === platform) {
      tab.className = `flex-1 py-3 text-sm font-medium bg-${cfg.color}-500/20 text-${cfg.color}-400 border-b-2 border-${cfg.color}-400`;
    } else {
      tab.className = 'flex-1 py-3 text-sm font-medium text-gray-400 hover:bg-dark-700';
    }
  });

  // Update tips
  document.getElementById('tipText').textContent = platformConfig[platform].tips;
  document.getElementById('charLimit').textContent = `Limit: ${platformConfig[platform].limit}`;
  document.getElementById('loadingPlatform').textContent = platform.charAt(0).toUpperCase() + platform.slice(1);

  // Regenerate for new platform if content is displayed (loading finished)
  if (currentCaptionItemId && document.getElementById('captionLoading').classList.contains('hidden')) {
    generateCaption(currentCaptionItemId);
  }
}

async function generateCaption(itemId) {
  currentCaptionItemId = itemId;
  document.getElementById('captionModal').classList.remove('hidden');
  document.getElementById('captionLoading').classList.remove('hidden');
  document.getElementById('captionResult').classList.add('hidden');
  document.getElementById('captionError').classList.add('hidden');
  document.getElementById('captionActions').classList.add('hidden');
  document.getElementById('loadingPlatform').textContent = currentPlatform.charAt(0).toUpperCase() + currentPlatform.slice(1);

  try {
    const res = await fetch(`${API}/generate-caption`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, platform: currentPlatform })
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Failed to generate caption');
    }

    document.getElementById('captionHeadline').value = data.caption.headline || '';
    document.getElementById('captionText').value = data.caption.caption || '';
    document.getElementById('captionHashtags').value = (data.caption.hashtags || []).map(h => h.startsWith('#') ? h : '#' + h).join(' ');

    currentArticleLink = data.articleLink || '';
    document.getElementById('articleLink').value = currentArticleLink;

    updateCharCount();

    document.getElementById('captionLoading').classList.add('hidden');
    document.getElementById('captionResult').classList.remove('hidden');
    document.getElementById('captionActions').classList.remove('hidden');
  } catch (e) {
    document.getElementById('captionLoading').classList.add('hidden');
    document.getElementById('captionError').classList.remove('hidden');
    document.getElementById('captionErrorText').textContent = e.message;
  }
}

function regenerateCaption() {
  if (currentCaptionItemId) {
    generateCaption(currentCaptionItemId);
  }
}

function closeCaptionModal() {
  document.getElementById('captionModal').classList.add('hidden');
  currentCaptionItemId = null;
}

function updateCharCount() {
  const headline = document.getElementById('captionHeadline').value;
  const caption = document.getElementById('captionText').value;
  const hashtags = document.getElementById('captionHashtags').value;

  document.getElementById('headlineCount').textContent = headline.length + ' chars';
  document.getElementById('captionCount').textContent = caption.length + ' chars';

  const total = headline.length + caption.length + hashtags.length + 4; // +4 for newlines
  document.getElementById('totalCount').textContent = total;

  const limit = platformConfig[currentPlatform].limit;
  const limitEl = document.getElementById('charLimit');
  limitEl.textContent = `${total}/${limit}`;
  limitEl.classList.toggle('char-over', total > limit);
}

function copyCaption(btn) {
  const headline = document.getElementById('captionHeadline').value;
  const caption = document.getElementById('captionText').value;
  const hashtags = document.getElementById('captionHashtags').value;

  let text = headline;
  if (caption) text += '\n\n' + caption;
  if (hashtags) text += '\n\n' + hashtags;
  if (currentArticleLink) text += '\n\n' + currentArticleLink;

  navigator.clipboard.writeText(text).then(() => {
    btn.classList.add('copy-flash');
    setTimeout(() => btn.classList.remove('copy-flash'), 300);
  });
}

function copyArticleLink() {
  navigator.clipboard.writeText(document.getElementById('articleLink').value);
}

// Close modals on escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeSettings();
    closeCaptionModal();
  }
});

// Tab switching
let currentTab = 'news';

function switchTab(tab) {
  currentTab = tab;

  // Update tab buttons
  const tabs = ['news', 'international', 'wizard'];
  const tabIds = ['tabNews', 'tabInternational', 'tabWizard'];
  const tabEmojis = ['📰', '🌍', '✨'];
  const tabLabels = ['News Feed', 'International Markets', 'Copy Wizard'];

  tabIds.forEach((id, i) => {
    const el = document.getElementById(id);
    if (tab === tabs[i]) {
      el.className = 'tab-btn active px-6 py-4 text-sm font-medium text-white flex items-center gap-2';
    } else {
      el.className = 'tab-btn px-6 py-4 text-sm font-medium text-gray-400 hover:text-white flex items-center gap-2';
    }
  });

  // Show/hide tabs
  document.getElementById('filterBar').classList.toggle('hidden', tab !== 'news');
  document.getElementById('newsTab').classList.toggle('hidden', tab !== 'news');
  document.getElementById('wizardTab').classList.toggle('hidden', tab !== 'wizard');
  document.getElementById('internationalTab').classList.toggle('hidden', tab !== 'international');

  // Load international news on first visit
  if (tab === 'international' && internationalNews.length === 0) {
    fetchInternationalNews();
  }
}

// Copy Wizard
let wizardPendingContent = null;
let wizardMessages = [];
let wizardSuggestions = [];

function sendToWizard() {
  const input = document.getElementById('wizardInput');
  const content = input.value.trim();
  if (!content) return;

  // Store the content and show channel selection
  wizardPendingContent = content;
  input.value = '';

  // Add user message to chat
  addWizardMessage('user', content);

  // Show channel selection
  document.getElementById('channelSelect').classList.remove('hidden');
}

async function submitToWizard() {
  if (!wizardPendingContent) return;

  const channels = [];
  if (document.getElementById('chkTwitter').checked) channels.push('twitter');
  if (document.getElementById('chkFacebook').checked) channels.push('facebook');
  if (document.getElementById('chkInstagram').checked) channels.push('instagram');

  if (channels.length === 0) {
    alert('Please select at least one channel');
    return;
  }

  // Hide channel selection
  document.getElementById('channelSelect').classList.add('hidden');

  // Add channel selection message
  addWizardMessage('system', `Generating suggestions for: ${channels.map(c => c === 'twitter' ? '𝕏' : c === 'facebook' ? 'Facebook' : '📷 Instagram').join(', ')}`);

  // Add loading message
  const loadingId = addWizardMessage('assistant', '<div class="flex items-center gap-2"><div class="spinner"></div> Analyzing with performance data...</div>', true);

  try {
    const res = await fetch(`${API}/wizard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: wizardPendingContent, channels })
    });

    const data = await res.json();

    if (!res.ok) throw new Error(data.error);

    // Store suggestions globally so copy buttons can reference them safely
    const baseIndex = wizardSuggestions.length;
    wizardSuggestions.push(...data.suggestions);

    // Format suggestions as cards
    const html = data.suggestions.map((s, i) => {
      const channelIcon = s.channel === 'twitter' ? '𝕏' : s.channel === 'facebook' ? 'f' : '📷';
      const channelColors = { twitter: ['sky', 'sky'], facebook: ['blue', 'blue'], instagram: ['pink', 'pink'] };
      const colors = channelColors[s.channel] || ['sky', 'sky'];
      const perfColors = { 'Very High': 'green', 'High': 'emerald', 'Medium': 'yellow', 'Low': 'red' };
      const perfColor = perfColors[s.performance] || 'red';
      const justifyId = `justify-${Date.now()}-${i}`;

      return `
        <div class="p-4 rounded-lg bg-dark-700 border border-dark-600 mb-3">
          <div class="flex items-center justify-between mb-2">
            <span class="px-2 py-1 rounded bg-${colors[0]}-500/20 text-${colors[1]}-400 text-sm font-medium">${channelIcon} ${s.channel.charAt(0).toUpperCase() + s.channel.slice(1)}</span>
            <div class="flex items-center gap-2">
              <span class="text-xs text-gray-500">${s.charCount} chars</span>
              <span class="px-2 py-0.5 rounded text-xs font-medium bg-${perfColor}-500/20 text-${perfColor}-400">${s.performance}</span>
            </div>
          </div>
          <p class="text-white mb-3">${escapeHtml(s.caption)}</p>
          <div class="flex items-center gap-2">
            <button onclick="copySuggestion(${baseIndex + i})" class="text-xs px-3 py-1.5 bg-dark-600 rounded hover:bg-dark-500">Copy</button>
            <button onclick="toggleJustify('${justifyId}')" class="text-xs px-3 py-1.5 bg-dark-600 rounded hover:bg-dark-500">Justify</button>
          </div>
          <div id="${justifyId}" class="hidden mt-3 p-3 bg-dark-800 rounded text-sm text-gray-400">${escapeHtml(s.justification)}</div>
        </div>
      `;
    }).join('');

    updateWizardMessage(loadingId, html);
  } catch (e) {
    updateWizardMessage(loadingId, `<span class="text-red-400">Error: ${e.message}</span>`);
  }

  wizardPendingContent = null;
}

function addWizardMessage(role, content, isHtml = false) {
  const id = 'msg-' + Date.now();
  const chatDiv = document.getElementById('wizardChat');

  const roleStyles = {
    user: 'bg-dark-700 ml-12',
    assistant: 'bg-dark-800 border border-dark-600 mr-12',
    system: 'bg-dark-700/50 text-center text-sm text-gray-400'
  };

  chatDiv.innerHTML += `
    <div id="${id}" class="p-4 rounded-xl ${roleStyles[role]}">
      ${role === 'user' ? '<div class="text-xs text-gray-500 mb-1">You</div>' : ''}
      ${role === 'assistant' ? '<div class="text-xs text-bitcoin-orange mb-1">✨ Copy Wizard</div>' : ''}
      <div class="wizard-content ${isHtml ? '' : 'whitespace-pre-wrap'}">${isHtml ? content : escapeHtml(content)}</div>
    </div>
  `;

  chatDiv.scrollTop = chatDiv.scrollHeight;
  return id;
}

function updateWizardMessage(id, content) {
  const msg = document.getElementById(id);
  if (msg) {
    msg.querySelector('.wizard-content').innerHTML = content;
  }
}

function toggleJustify(id) {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('hidden');
}

function copyText(text) {
  navigator.clipboard.writeText(text);
}

function copySuggestion(index) {
  if (wizardSuggestions[index]) {
    navigator.clipboard.writeText(wizardSuggestions[index].caption);
  }
}

// International Markets functions
async function fetchInternationalNews() {
  try {
    const res = await fetch(`${API}/international`);
    internationalNews = await res.json();
    renderInternationalNews();
  } catch (e) {
    console.error('Failed to fetch international news:', e);
    document.getElementById('internationalFeed').innerHTML = '<p class="text-center text-red-400 py-8">Failed to load international news</p>';
  }
}

function setRegion(region) {
  currentRegion = region;

  // Update region buttons
  const regions = ['all', 'europe', 'mena', 'asia'];
  const ids = ['regionAll', 'regionEurope', 'regionMena', 'regionAsia'];
  ids.forEach((id, i) => {
    const el = document.getElementById(id);
    if (region === regions[i]) {
      el.className = 'sort-btn active px-4 py-2 rounded-lg text-sm font-medium text-white';
    } else {
      el.className = 'sort-btn px-4 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white';
    }
  });

  renderInternationalNews();
}

function renderInternationalNews() {
  let items = [...internationalNews];

  // Filter by region
  if (currentRegion !== 'all') {
    items = items.filter(item => item.region === currentRegion);
  }

  // Always sort by recent for international
  items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  document.getElementById('intlItemCount').textContent = `${items.length} articles`;

  if (items.length === 0) {
    document.getElementById('internationalFeed').innerHTML = `
      <div class="text-center py-12">
        <div class="text-4xl mb-4">🌍</div>
        <p class="text-gray-400">No international news found for this region</p>
        <p class="text-gray-500 text-sm mt-2">Try selecting a different region or check back later</p>
      </div>
    `;
    return;
  }

  const regionEmoji = { europe: '🇪🇺', mena: '🇦🇪', asia: '🇭🇰' };
  const regionLabel = { europe: 'Europe', mena: 'MENA', asia: 'Asia-Pacific' };

  document.getElementById('internationalFeed').innerHTML = items.map(item => {
    const { emoji } = analyzeUrgency(item);
    const time = timeAgo(item.publishedAt);
    const scores = item.socialScores || { twitter: 50, facebook: 50, instagram: 50, reasons: { twitter: [], facebook: [], instagram: [] } };
    const avgScore = Math.round((scores.twitter + scores.facebook + scores.instagram) / 3);

    return `
      <article class="news-card rounded-2xl p-5 border border-dark-600/50">
        <div class="flex items-start justify-between gap-4">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-3 mb-3 flex-wrap">
              <span class="text-2xl">${emoji}</span>
              <span class="badge bg-dark-600/50 text-gray-300 border border-dark-500/50">${item.source}</span>
              <span class="badge bg-blue-500/15 text-blue-400 border border-blue-500/20">${regionEmoji[item.region] || '🌍'} ${regionLabel[item.region] || item.region}</span>
              <span class="text-xs text-gray-500 font-medium">${time}</span>
            </div>
            <h3 class="font-semibold text-white mb-2 leading-snug text-[15px]">${escapeHtml(item.title)}</h3>
          </div>
          <div class="flex flex-col items-end gap-1">
            <div class="score-tooltip">
              <div class="flex items-center gap-2 px-3 py-2 rounded-lg bg-dark-700/50 border border-dark-600/50">
                <span class="text-xs text-gray-500">Avg</span>
                <span class="${avgScore >= 70 ? 'text-green-400' : avgScore >= 50 ? 'text-yellow-400' : 'text-red-400'} font-bold text-sm">${avgScore}</span>
              </div>
              <div class="tooltip-content text-xs">
                <div class="mb-3 font-semibold text-white">Social Scores</div>
                <div class="space-y-2">
                  <div class="flex justify-between gap-4"><span class="text-gray-400">𝕏 Twitter:</span><span class="text-white font-medium">${scores.twitter}</span></div>
                  <div class="flex justify-between gap-4"><span class="text-gray-400">f Facebook:</span><span class="text-white font-medium">${scores.facebook}</span></div>
                  <div class="flex justify-between gap-4"><span class="text-gray-400">📷 Instagram:</span><span class="text-white font-medium">${scores.instagram}</span></div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="flex items-center justify-between mt-4 pt-4 border-t border-dark-600/50">
          <a href="${item.link}" target="_blank" class="btn-secondary flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-bitcoin-orange hover:text-bitcoin-light">
            Read More →
          </a>
          <button onclick="generateCaption('${item.id}')" class="btn-secondary px-4 py-2 rounded-lg text-xs font-medium text-gray-400 hover:text-white">
            ✍️ Caption
          </button>
        </div>
      </article>
    `;
  }).join('');
}

// Initial load + auto-refresh
fetchNews();
setInterval(fetchNews, 30000);
