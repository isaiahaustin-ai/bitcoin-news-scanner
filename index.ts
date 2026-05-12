import express from 'express';
import cors from 'cors';
import Parser from 'rss-parser';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const parser = new Parser({
  timeout: 15000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  },
});

app.use(cors());
app.use(express.json());

// In-memory cache
let newsCache: NewsItem[] = [];
let trendingKeywords: Map<string, KeywordData> = new Map();
let userPreferences: { liked: string[], disliked: string[] } = { liked: [], disliked: [] };

interface NewsItem {
  id: string;
  title: string;
  content: string;
  link: string;
  source: string;
  sourceType: 'news' | 'telegram';
  publishedAt: string;
  fetchedAt: string;
  keywords?: string[];
}

interface KeywordData {
  mentions: { timestamp: Date; source: string }[];
}

interface FeedSource {
  id: string;
  name: string;
  url: string;
  type: 'news';
}

// RSS Feed Sources - All news
const NEWS_SOURCES: FeedSource[] = [
  { id: 'bitcoinmagazine', name: 'Bitcoin Magazine', url: 'https://bitcoinmagazine.com/feed', type: 'news' },
  { id: 'google-btc', name: 'Google News', url: 'https://news.google.com/rss/search?q=bitcoin&hl=en-US&gl=US&ceid=US:en', type: 'news' },
  { id: 'coindesk', name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', type: 'news' },
  { id: 'decrypt', name: 'Decrypt', url: 'https://decrypt.co/feed', type: 'news' },
  { id: 'cointelegraph', name: 'Cointelegraph', url: 'https://cointelegraph.com/rss', type: 'news' },
  { id: 'bitcoinist', name: 'Bitcoinist', url: 'https://bitcoinist.com/feed/', type: 'news' },
  { id: 'theblock', name: 'The Block', url: 'https://www.theblock.co/rss.xml', type: 'news' },
];

// International Market Sources by Region
interface RegionalSource extends FeedSource {
  region: 'europe' | 'mena' | 'asia';
}

const INTERNATIONAL_SOURCES: RegionalSource[] = [
  // EUROPE
  { id: 'google-btc-uk', name: 'Google UK', url: 'https://news.google.com/rss/search?q=bitcoin&hl=en-GB&gl=GB&ceid=GB:en', type: 'news', region: 'europe' },
  { id: 'google-btc-de', name: 'Google Germany', url: 'https://news.google.com/rss/search?q=bitcoin&hl=de&gl=DE&ceid=DE:de', type: 'news', region: 'europe' },
  { id: 'google-ecb', name: 'ECB Bitcoin', url: 'https://news.google.com/rss/search?q=ECB+bitcoin+OR+european+central+bank+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'europe' },
  { id: 'google-mica', name: 'EU MiCA', url: 'https://news.google.com/rss/search?q=MiCA+regulation+OR+EU+crypto+regulation&hl=en&gl=US&ceid=US:en', type: 'news', region: 'europe' },
  { id: 'google-swiss', name: 'Swiss Crypto', url: 'https://news.google.com/rss/search?q=switzerland+bitcoin+OR+swiss+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'europe' },
  { id: 'google-uk-fca', name: 'UK FCA Crypto', url: 'https://news.google.com/rss/search?q=FCA+crypto+OR+UK+bitcoin+regulation&hl=en&gl=GB&ceid=GB:en', type: 'news', region: 'europe' },

  // MENA (Middle East & North Africa) - UAE focused
  { id: 'google-dubai', name: 'Dubai', url: 'https://news.google.com/rss/search?q=dubai+bitcoin+OR+dubai+crypto&hl=en&gl=AE&ceid=AE:en', type: 'news', region: 'mena' },
  { id: 'google-uae', name: 'UAE', url: 'https://news.google.com/rss/search?q=UAE+crypto+OR+emirates+bitcoin&hl=en&gl=AE&ceid=AE:en', type: 'news', region: 'mena' },
  { id: 'google-abudhabi', name: 'Abu Dhabi', url: 'https://news.google.com/rss/search?q=abu+dhabi+crypto+OR+ADGM+bitcoin&hl=en&gl=US&ceid=US:en', type: 'news', region: 'mena' },
  { id: 'google-vara', name: 'VARA Dubai', url: 'https://news.google.com/rss/search?q=VARA+dubai+OR+virtual+assets+dubai&hl=en&gl=US&ceid=US:en', type: 'news', region: 'mena' },
  { id: 'google-mideast', name: 'Middle East', url: 'https://news.google.com/rss/search?q=middle+east+bitcoin+OR+gulf+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'mena' },
  { id: 'google-saudi', name: 'Saudi Arabia', url: 'https://news.google.com/rss/search?q=saudi+bitcoin+OR+riyadh+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'mena' },

  // ASIA
  { id: 'google-japan', name: 'Japan Crypto', url: 'https://news.google.com/rss/search?q=japan+bitcoin+OR+japanese+crypto+yen&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
  { id: 'google-korea', name: 'South Korea', url: 'https://news.google.com/rss/search?q=south+korea+bitcoin+OR+korean+crypto+won&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
  { id: 'google-china', name: 'China Crypto', url: 'https://news.google.com/rss/search?q=china+bitcoin+OR+chinese+crypto+ban+OR+hong+kong+bitcoin&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
  { id: 'google-india', name: 'India Crypto', url: 'https://news.google.com/rss/search?q=india+bitcoin+OR+indian+crypto+rupee&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
  { id: 'google-singapore', name: 'Singapore', url: 'https://news.google.com/rss/search?q=singapore+bitcoin+OR+MAS+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
  { id: 'google-australia', name: 'Australia', url: 'https://news.google.com/rss/search?q=australia+bitcoin+OR+australian+crypto&hl=en&gl=AU&ceid=AU:en', type: 'news', region: 'asia' },
  { id: 'google-indonesia', name: 'Indonesia', url: 'https://news.google.com/rss/search?q=indonesia+bitcoin+OR+indonesian+crypto&hl=en&gl=US&ceid=US:en', type: 'news', region: 'asia' },
];

// Regional keywords for content matching
const REGIONAL_KEYWORDS = {
  europe: ['ecb', 'european', 'eu', 'mica', 'euro', 'germany', 'german', 'france', 'french', 'uk', 'britain', 'british', 'fca', 'swiss', 'switzerland', 'netherlands', 'spain', 'italy', 'portugal', 'sweden', 'norway', 'denmark', 'poland', 'czech', 'austria', 'belgium', 'ireland', 'finland', 'bafin', 'bundesbank', 'bank of england', 'esma'],
  mena: ['uae', 'dubai', 'abu dhabi', 'emirates', 'saudi', 'arabia', 'qatar', 'bahrain', 'kuwait', 'oman', 'israel', 'tel aviv', 'turkey', 'turkish', 'lira', 'iran', 'egypt', 'morocco', 'jordan', 'lebanon', 'middle east', 'gulf', 'gcc', 'vara', 'adgm'],
  asia: ['japan', 'japanese', 'yen', 'korea', 'korean', 'won', 'china', 'chinese', 'yuan', 'renminbi', 'hong kong', 'india', 'indian', 'rupee', 'singapore', 'mas', 'indonesia', 'thailand', 'vietnam', 'philippines', 'malaysia', 'taiwan', 'australia', 'australian', 'new zealand', 'boj', 'pboc', 'rbi', 'fsa'],
};

// Cache for international news
let internationalCache: (NewsItem & { region: string })[] = [];


// Telegram channels to scrape
const TELEGRAM_CHANNELS = [
  { id: 'bitcoinmagazine', name: 'Bitcoin Magazine', channel: 'bitcoinmagazineofficial' },
  { id: 'whalealert', name: 'Whale Alert', channel: 'whale_alert_io' },
  { id: 'cointelegraph', name: 'Cointelegraph', channel: 'caborato' },
  { id: 'coindesk', name: 'CoinDesk', channel: 'CoinDesk' },
  { id: 'watcherguru', name: 'Watcher Guru', channel: 'WatcherGuruUpdates' },
  { id: 'deltaone', name: 'Walter Bloomberg', channel: 'wikiresearch' }, // Breaking financial news
  { id: 'unfolded', name: 'Unfolded', channel: 'Unfolded' },
];

// Keywords for content analysis
const IMPORTANT_KEYWORDS = [
  'bitcoin', 'btc', 'sats', 'satoshi', 'lightning', 'etf', 'halving', 'hashrate',
  'mining', 'miner', 'whale', 'wallet', 'blockchain', 'mempool', 'bullish', 'bearish',
  'regulation', 'sec', 'fed', 'federal', 'reserve', 'powell', 'inflation', 'rates',
  'blackrock', 'fidelity', 'grayscale', 'microstrategy', 'saylor', 'coinbase', 'binance',
  'trump', 'strategic', 'reserve', 'ordinals', 'institutional', 'adoption', 'crash',
  'surge', 'pump', 'dump', 'ath', 'breakout', 'support', 'resistance', 'million', 'billion'
];

function extractKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  return IMPORTANT_KEYWORDS.filter(kw => lower.includes(kw));
}

function cleanHtml(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Fetch Telegram channel messages via public web preview
async function fetchTelegramChannel(channel: { id: string; name: string; channel: string }): Promise<NewsItem[]> {
  try {
    const url = `https://t.me/s/${channel.channel}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html',
      },
    });

    if (!response.ok) {
      throw new Error(`Status ${response.status}`);
    }

    const html = await response.text();
    const items: NewsItem[] = [];

    // Parse messages from Telegram web preview
    // Messages are in divs with class "tgme_widget_message_text"
    const messageRegex = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    const timeRegex = /<time[^>]*datetime="([^"]+)"[^>]*>/gi;
    const linkRegex = /data-post="([^"]+)"/gi;

    // Find all message blocks
    const messageBlocks = html.match(/<div class="tgme_widget_message_wrap[^"]*"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/gi) || [];

    for (const block of messageBlocks.slice(0, 15)) {
      // Extract message text
      const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      // Extract timestamp
      const timeMatch = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>/i);
      // Extract post ID
      const postMatch = block.match(/data-post="([^"]+)"/i);

      if (textMatch) {
        const text = cleanHtml(textMatch[1]);
        if (text && text.length > 10) {
          const postId = postMatch ? postMatch[1] : crypto.createHash('md5').update(text).digest('hex');
          const messageLink = postMatch ? `https://t.me/${postMatch[1]}` : `https://t.me/${channel.channel}`;

          let publishedAt = new Date().toISOString();
          if (timeMatch) {
            const parsed = new Date(timeMatch[1]);
            if (!isNaN(parsed.getTime())) {
              publishedAt = parsed.toISOString();
            }
          }

          const id = crypto.createHash('md5').update(messageLink).digest('hex');
          items.push({
            id,
            title: text.length > 200 ? text.substring(0, 200) + '...' : text,
            content: text,
            link: messageLink,
            source: `📱 ${channel.name}`,
            sourceType: 'telegram',
            publishedAt,
            fetchedAt: new Date().toISOString(),
            keywords: extractKeywords(text),
          });
        }
      }
    }

    if (items.length > 0) {
      console.log(`Got ${items.length} messages from Telegram @${channel.channel}`);
    }
    return items;
  } catch (error) {
    console.error(`Telegram fetch failed for ${channel.name}:`, (error as Error).message);
    return [];
  }
}

async function fetchRSSFeed(source: FeedSource): Promise<NewsItem[]> {
  try {
    const feed = await parser.parseURL(source.url);
    const items: NewsItem[] = [];

    for (const entry of (feed.items || []).slice(0, 15)) {
      if (!entry.title || !entry.link) continue;

      const id = crypto.createHash('md5').update(entry.link).digest('hex');

      let publishedAt = new Date();
      if (entry.pubDate) {
        const parsed = new Date(entry.pubDate);
        if (!isNaN(parsed.getTime())) publishedAt = parsed;
      } else if (entry.isoDate) {
        const parsed = new Date(entry.isoDate);
        if (!isNaN(parsed.getTime())) publishedAt = parsed;
      }

      // Skip items older than 48 hours
      if (publishedAt.getTime() < Date.now() - 48 * 60 * 60 * 1000) continue;

      const content = cleanHtml(entry.contentSnippet || entry.content || entry.summary || '');
      const title = cleanHtml(entry.title);
      const fullText = `${title} ${content}`;

      items.push({
        id,
        title,
        content: content || title,
        link: entry.link,
        source: source.name,
        sourceType: source.type,
        publishedAt: publishedAt.toISOString(),
        fetchedAt: new Date().toISOString(),
        keywords: extractKeywords(fullText),
      });
    }

    return items;
  } catch (error) {
    console.error(`RSS fetch failed for ${source.name}:`, (error as Error).message);
    return [];
  }
}

async function fetchAllFeeds() {
  console.log('Fetching all feeds...');

  // Fetch RSS feeds
  const rssPromises = NEWS_SOURCES.map(source => fetchRSSFeed(source));

  // Fetch Telegram channels
  const telegramPromises = TELEGRAM_CHANNELS.map(channel => fetchTelegramChannel(channel));

  const [rssResults, telegramResults] = await Promise.all([
    Promise.allSettled(rssPromises),
    Promise.allSettled(telegramPromises),
  ]);

  const newItems: NewsItem[] = [];

  // Process RSS results
  for (const result of rssResults) {
    if (result.status === 'fulfilled') {
      for (const item of result.value) {
        if (!newsCache.find(n => n.id === item.id)) {
          newItems.push(item);
          updateTrending(item);
        }
      }
    }
  }

  // Process Telegram results
  let telegramCount = 0;
  for (const result of telegramResults) {
    if (result.status === 'fulfilled' && result.value.length > 0) {
      telegramCount += result.value.length;
      for (const item of result.value) {
        if (!newsCache.find(n => n.id === item.id)) {
          newItems.push(item);
          updateTrending(item);
        }
      }
    }
  }

  newsCache = [...newItems, ...newsCache].slice(0, 500);
  console.log(`Fetched ${newItems.length} new items (${telegramCount} from Telegram). Total: ${newsCache.length}`);
}

function updateTrending(item: NewsItem) {
  const keywords = item.keywords || [];
  for (const kw of keywords) {
    if (!trendingKeywords.has(kw)) {
      trendingKeywords.set(kw, { mentions: [] });
    }
    trendingKeywords.get(kw)!.mentions.push({
      timestamp: new Date(),
      source: item.source,
    });
  }
}

function getTrendingKeywords() {
  const now = Date.now();
  const fourHoursAgo = now - 4 * 60 * 60 * 1000;
  const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;

  const trending: any[] = [];

  for (const [keyword, data] of trendingKeywords.entries()) {
    data.mentions = data.mentions.filter(m => m.timestamp.getTime() > twentyFourHoursAgo);

    const count4hr = data.mentions.filter(m => m.timestamp.getTime() > fourHoursAgo).length;

    if (count4hr >= 2) {
      const sources = [...new Set(data.mentions.map(m => m.source))];
      trending.push({
        keyword,
        count4hr,
        mentionedBy: sources.slice(0, 3),
        isEmerging: count4hr >= 5,
      });
    }
  }

  return trending.sort((a, b) => b.count4hr - a.count4hr).slice(0, 15);
}

// Calculate relevance score based on user preferences
function calculateRelevanceScore(item: NewsItem): number {
  const keywords = item.keywords || [];
  let score = 0;

  for (const kw of keywords) {
    if (userPreferences.liked.includes(kw)) score += 2;
    if (userPreferences.disliked.includes(kw)) score -= 2;
  }

  return score;
}

// API Routes
app.get('/api/trending', (req, res) => {
  res.json(getTrendingKeywords());
});

app.post('/api/feedback', (req, res) => {
  const { itemId, type } = req.body; // type: 'like' or 'dislike'

  const item = newsCache.find(n => n.id === itemId);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  const keywords = item.keywords || [];

  if (type === 'like') {
    // Add keywords to liked, remove from disliked
    for (const kw of keywords) {
      if (!userPreferences.liked.includes(kw)) {
        userPreferences.liked.push(kw);
      }
      userPreferences.disliked = userPreferences.disliked.filter(k => k !== kw);
    }
  } else if (type === 'dislike') {
    // Add keywords to disliked, remove from liked
    for (const kw of keywords) {
      if (!userPreferences.disliked.includes(kw)) {
        userPreferences.disliked.push(kw);
      }
      userPreferences.liked = userPreferences.liked.filter(k => k !== kw);
    }
  }

  console.log('Updated preferences:', { liked: userPreferences.liked.length, disliked: userPreferences.disliked.length });

  res.json({ success: true, preferences: userPreferences });
});

app.get('/api/preferences', (req, res) => {
  res.json(userPreferences);
});

app.post('/api/refresh', async (req, res) => {
  await fetchAllFeeds();
  res.json({ count: newsCache.length });
});

// Anthropic API key storage
let anthropicApiKey = '';

app.post('/api/settings', (req, res) => {
  const { anthropicApiKey: key } = req.body;
  if (key) {
    anthropicApiKey = key;
    console.log('Anthropic API key saved');
  }
  res.json({ success: true });
});

// AI Summary endpoint
app.post('/api/summarize', async (req, res) => {
  const { itemId } = req.body;

  if (!anthropicApiKey) {
    return res.status(400).json({ error: 'API key not set. Click Settings (gear icon) to add your Anthropic API key.' });
  }

  const item = newsCache.find(n => n.id === itemId);
  if (!item) {
    return res.status(404).json({ error: 'Article not found' });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: `Summarize this Bitcoin/crypto news in 1-2 short paragraphs. Be concise, factual, and highlight the key points. Use a professional tone.

Title: ${item.title}
Content: ${item.content}
Source: ${item.source}

Write only the summary, no intro or labels.`
        }]
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${error}`);
    }

    const data = await response.json();
    const summary = data.content[0].text;

    res.json({ success: true, summary });
  } catch (error) {
    console.error('Summary generation failed:', error);
    res.status(500).json({ error: (error as Error).message });
  }
});

// Calculate social media scores for an article with reasons
function calculateSocialScores(title: string, content: string): {
  twitter: number; facebook: number; instagram: number;
  reasons: { twitter: string[]; facebook: string[]; instagram: string[] }
} {
  const text = `${title} ${content}`.toLowerCase();
  const titleLen = title.length;

  let twitter = 50, facebook = 50, instagram = 50;
  const reasons = { twitter: [] as string[], facebook: [] as string[], instagram: [] as string[] };

  // ALTCOIN PENALTY - Bitcoin Magazine is Bitcoin-only
  const altcoins = /\b(ethereum|eth|solana|sol|xrp|ripple|cardano|ada|dogecoin|doge|shiba|shib|avax|avalanche|polkadot|dot|chainlink|link|polygon|matic|litecoin|ltc|tron|trx|stellar|xlm|cosmos|atom|algorand|algo|near|aptos|apt|sui|arbitrum|arb|optimism|meme.?coin|altcoin|alt.?season|defi|nft(?!.*bitcoin)|token(?!.*bitcoin)|pepe|bonk|floki|bnb|binance coin)\b/i;
  if (altcoins.test(text)) {
    twitter -= 40; facebook -= 40; instagram -= 40;
    reasons.twitter.push('-40 Altcoin content (BTC-only pub)');
    reasons.facebook.push('-40 Altcoin content (BTC-only pub)');
    reasons.instagram.push('-40 Altcoin content (BTC-only pub)');
  }

  // Breaking news tags boost all platforms
  if (/breaking|just in|new:|alert/i.test(text)) {
    twitter += 20; facebook += 10; instagram += 15;
    reasons.twitter.push('+20 Breaking news tag');
    reasons.facebook.push('+10 Breaking news tag');
    reasons.instagram.push('+15 Breaking news tag');
  }

  // Numbers/stats boost Twitter significantly
  if (/\$[\d,]+|\d+%|\d+ (million|billion|thousand)/i.test(text)) {
    twitter += 15; facebook += 8; instagram += 10;
    reasons.twitter.push('+15 Contains numbers/stats');
    reasons.facebook.push('+8 Contains numbers/stats');
    reasons.instagram.push('+10 Contains numbers/stats');
  }

  // Short titles perform better
  if (titleLen < 100) {
    twitter += 10; facebook += 12; instagram += 15;
    reasons.twitter.push('+10 Short title (<100 chars)');
    reasons.facebook.push('+12 Short title (<100 chars)');
    reasons.instagram.push('+15 Short title (<100 chars)');
  } else if (titleLen > 200) {
    twitter -= 15; facebook -= 10; instagram -= 10;
    reasons.twitter.push('-15 Long title (>200 chars)');
    reasons.facebook.push('-10 Long title (>200 chars)');
    reasons.instagram.push('-10 Long title (>200 chars)');
  }

  // Hot topics
  if (/trump|etf|sec|regulation|blackrock|fidelity|saylor|microstrategy/i.test(text)) {
    twitter += 12; facebook += 15; instagram += 10;
    reasons.twitter.push('+12 Hot topic (ETF/regulation/institutional)');
    reasons.facebook.push('+15 Hot topic (ETF/regulation/institutional)');
    reasons.instagram.push('+10 Hot topic (ETF/regulation/institutional)');
  }

  // Price milestones
  if (/\$\d+k|\$\d{2,3},\d{3}|ath|all.time.high|record/i.test(text)) {
    twitter += 10; facebook += 12; instagram += 18;
    reasons.twitter.push('+10 Price milestone/ATH');
    reasons.facebook.push('+12 Price milestone/ATH');
    reasons.instagram.push('+18 Price milestone/ATH');
  }

  // Whale/large transactions
  if (/whale|transfer|moved|billion|million.*btc/i.test(text)) {
    twitter += 8; facebook += 10; instagram += 8;
    reasons.twitter.push('+8 Whale/large transaction');
    reasons.facebook.push('+10 Whale/large transaction');
    reasons.instagram.push('+8 Whale/large transaction');
  }

  // Personal stories (good for engagement)
  if (/bought|acquired|hodl|holder|my bitcoin|finally/i.test(text)) {
    twitter += 5; facebook += 15; instagram += 12;
    reasons.twitter.push('+5 Personal story angle');
    reasons.facebook.push('+15 Personal story angle');
    reasons.instagram.push('+12 Personal story angle');
  }

  // Questions hurt Twitter but ok elsewhere
  if (/\?/.test(title)) {
    twitter -= 10; facebook += 2; instagram += 2;
    reasons.twitter.push('-10 Contains question (hurts Twitter)');
    reasons.facebook.push('+2 Contains question');
    reasons.instagram.push('+2 Contains question');
  }

  // Add base score note
  reasons.twitter.unshift('Base: 50');
  reasons.facebook.unshift('Base: 50');
  reasons.instagram.unshift('Base: 50');

  return {
    twitter: Math.min(100, Math.max(0, twitter)),
    facebook: Math.min(100, Math.max(0, facebook)),
    instagram: Math.min(100, Math.max(0, instagram)),
    reasons,
  };
}

// Add scores to news endpoint
app.get('/api/news', (req, res) => {
  let items = newsCache.map(item => ({
    ...item,
    socialScores: calculateSocialScores(item.title, item.content),
    relevanceScore: userPreferences.liked.length > 0 || userPreferences.disliked.length > 0
      ? calculateRelevanceScore(item)
      : 0,
  }));

  res.json(items);
});

// Caption Generation endpoint with platform optimization
app.post('/api/generate-caption', async (req, res) => {
  const { itemId, platform = 'twitter' } = req.body;

  if (!anthropicApiKey) {
    return res.status(400).json({ error: 'Anthropic API key not configured. Go to Settings.' });
  }

  const item = newsCache.find(n => n.id === itemId);
  if (!item) {
    return res.status(404).json({ error: 'Article not found' });
  }

  const platformGuidelines: Record<string, string> = {
    twitter: `TWITTER OPTIMIZATION:
- Keep total caption under 180 characters
- Start with "BREAKING:" or "JUST IN:" for news
- Include specific numbers/stats
- NO questions - statements only
- Use 0-1 emojis max
- ALL CAPS for key emphasis words`,

    facebook: `FACEBOOK OPTIMIZATION:
- Keep caption under 120 characters
- Minimal emojis (0-2 max)
- Focus on human interest angle
- Can be slightly longer for storytelling
- ALL CAPS for emphasis
- Status-style posts work best`,

    instagram: `INSTAGRAM OPTIMIZATION:
- Keep caption under 100 characters
- USE MORE EMOJIS (3-5) 🔥📈💰
- ALL CAPS for key words
- Visual/milestone focused
- Make it shareable
- Price achievements perform best`
  };

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: `You are a social media expert for Bitcoin Magazine. Generate a ${platform.toUpperCase()} optimized caption.

${platformGuidelines[platform] || platformGuidelines.twitter}

ARTICLE:
Title: ${item.title}
Content: ${item.content}
Source: ${item.source}

Generate in this JSON format:
{
  "headline": "Punchy headline (platform-optimized length)",
  "caption": "The main caption text optimized for ${platform}",
  "hashtags": ["relevant", "hashtags", "forPlatform"]
}

BRAND VOICE: Direct, authoritative, Bitcoin-centric, no fluff.

Return ONLY valid JSON.`
        }]
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${error}`);
    }

    const data = await response.json();
    let captionText = data.content[0].text;

    // Clean up potential markdown code blocks
    captionText = captionText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

    const caption = JSON.parse(captionText);

    res.json({
      success: true,
      platform,
      caption,
      articleLink: item.link,
      charCount: (caption.headline?.length || 0) + (caption.caption?.length || 0),
    });
  } catch (error) {
    console.error('Caption generation failed:', error);
    res.status(500).json({ error: (error as Error).message });
  }
});

// Copy Wizard endpoint - AI trained on social media performance data
app.post('/api/wizard', async (req, res) => {
  const { content, channels } = req.body;

  if (!anthropicApiKey) {
    return res.status(400).json({ error: 'API key not set. Click Settings (gear icon) to add your Anthropic API key.' });
  }

  if (!content || !channels || channels.length === 0) {
    return res.status(400).json({ error: 'Content and channels are required' });
  }

  const channelData: Record<string, string> = {
    twitter: `TWITTER/X BEST PRACTICES (from 129 posts analyzed):
- Engagement rate: 4.47%, Viral rate: 76.7%
- OPTIMAL: Under 180 characters (top posts avg 167 chars vs 254 for bottom)
- 77.4% of top posts use "BREAKING:" or "JUST IN:" tags
- Include numbers/stats (96.8% of top posts have them)
- AVOID questions (only 6.5% of top posts vs 41.9% of bottom)
- Best times: 10 AM, 3 PM, 9 AM, weekends perform 60% better
- Status posts (5.01% engagement) FAR outperform replies (0.95%) and quotes (0.46%)
- Use minimal emojis (0-1 max)`,

    facebook: `FACEBOOK BEST PRACTICES (from 2,121 posts analyzed):
- Engagement rate: 7.07%, Viral rate: 97% (excellent!)
- OPTIMAL: Under 120 characters (top posts avg 101 chars)
- Status updates (8.59%) and Albums (7.54%) perform best
- LESS emojis = better (49.5% in top posts vs 66.7% in bottom)
- ALL CAPS for emphasis works well (73.6% of top posts)
- Best times: 6 AM (10.5%!), late night (11 PM-2 AM), Saturdays
- Reels underperform (4.45%) - save video for Instagram
- Human interest stories and personal Bitcoin journeys resonate`,

    instagram: `INSTAGRAM BEST PRACTICES (from 578 posts analyzed):
- Engagement rate: 3.19%, Viral rate: only 17.1% (needs work!)
- OPTIMAL: Under 100 characters (top posts avg 88 chars)
- Carousel albums are KING (6.70% engagement)
- MORE emojis = better (80.6% in top posts vs 68.1% in bottom) 🔥📈💰
- ALL CAPS for key words (83.3% of top posts)
- 76.4% of top posts use breaking news tags
- Price milestones perform exceptionally well
- Best times: 1-3 AM (late night!), weekends`
  };

  const selectedChannelData = channels.map((c: string) => channelData[c] || '').join('\n\n');

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 2048,
        system: `You are the Copy Wizard for Bitcoin Magazine. Generate concise social media copy.

PERFORMANCE DATA:
${selectedChannelData}

BRAND VOICE: Direct, authoritative, Bitcoin-centric, no fluff.

Return ONLY valid JSON in this exact format:
{
  "suggestions": [
    {
      "channel": "twitter",
      "caption": "The optimized caption text",
      "charCount": 142,
      "performance": "High",
      "justification": "Detailed explanation of why this works based on the data..."
    }
  ]
}

Performance ratings: Low, Medium, High, Very High
Include one object per requested channel.`,
        messages: [{
          role: 'user',
          content: `Create social media copy for: ${channels.join(', ').toUpperCase()}

Content:
${content}

Return JSON only.`
        }]
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${error}`);
    }

    const data = await response.json();
    let wizardResponse = data.content[0].text;

    // Clean up and parse JSON
    wizardResponse = wizardResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const parsed = JSON.parse(wizardResponse);

    res.json({ success: true, suggestions: parsed.suggestions });
  } catch (error) {
    console.error('Wizard error:', error);
    res.status(500).json({ error: (error as Error).message });
  }
});

// Fetch international news feeds
async function fetchInternationalFeeds() {
  console.log('Fetching international feeds...');

  const promises = INTERNATIONAL_SOURCES.map(async (source) => {
    try {
      const feed = await parser.parseURL(source.url);
      const items: (NewsItem & { region: string })[] = [];

      for (const entry of (feed.items || []).slice(0, 10)) {
        if (!entry.title || !entry.link) continue;

        const id = crypto.createHash('md5').update(entry.link).digest('hex');

        let publishedAt = new Date();
        if (entry.pubDate) {
          const parsed = new Date(entry.pubDate);
          if (!isNaN(parsed.getTime())) publishedAt = parsed;
        } else if (entry.isoDate) {
          const parsed = new Date(entry.isoDate);
          if (!isNaN(parsed.getTime())) publishedAt = parsed;
        }

        // Skip items older than 72 hours for international news
        if (publishedAt.getTime() < Date.now() - 72 * 60 * 60 * 1000) continue;

        const content = cleanHtml(entry.contentSnippet || entry.content || entry.summary || '');
        const title = cleanHtml(entry.title);

        items.push({
          id,
          title,
          content: content || title,
          link: entry.link,
          source: source.name,
          sourceType: 'news',
          publishedAt: publishedAt.toISOString(),
          fetchedAt: new Date().toISOString(),
          keywords: extractKeywords(`${title} ${content}`),
          region: source.region,
        });
      }

      return items;
    } catch (error) {
      console.error(`International feed failed for ${source.name}:`, (error as Error).message);
      return [];
    }
  });

  const results = await Promise.allSettled(promises);
  const newItems: (NewsItem & { region: string })[] = [];

  for (const result of results) {
    if (result.status === 'fulfilled') {
      for (const item of result.value) {
        if (!internationalCache.find(n => n.id === item.id)) {
          newItems.push(item);
        }
      }
    }
  }

  internationalCache = [...newItems, ...internationalCache].slice(0, 300);
  console.log(`International: ${newItems.length} new items. Total: ${internationalCache.length}`);
}

// Detect region from content if not already tagged
function detectRegion(text: string): string | null {
  const lower = text.toLowerCase();

  for (const [region, keywords] of Object.entries(REGIONAL_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw)) return region;
    }
  }

  return null;
}

// International news endpoint
app.get('/api/international', (req, res) => {
  const region = req.query.region as string | undefined;

  let items = internationalCache.map(item => ({
    ...item,
    socialScores: calculateSocialScores(item.title, item.content),
  }));

  // Filter by region if specified
  if (region && ['europe', 'mena', 'asia'].includes(region)) {
    items = items.filter(item => item.region === region);
  }

  // Sort by recent (default)
  items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  res.json(items);
});

// Serve the public HTML file
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public.html'));
});

// Initial fetch and polling
fetchAllFeeds();
fetchInternationalFeeds();
setInterval(fetchAllFeeds, 120000); // Every 2 minutes to avoid rate limiting
setInterval(fetchInternationalFeeds, 180000); // Every 3 minutes for international

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
