#!/usr/bin/env node
/**
 * LinkedIn Saved Posts Scraper
 * Uses Puppeteer with stealth to capture your saved posts
 *
 * USAGE:
 * 1. cd headless && npm install (first time only)
 * 2. npm start
 * 3. Log in to LinkedIn if prompted (only needed first time)
 *
 * Your login is saved locally, so you won't need to log in again.
 * This uses a separate Chrome profile, so your main Chrome can stay open.
 */

import puppeteer from 'puppeteer';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import https from 'https';
import http from 'http';

// ============================================
// CONFIG
// ============================================
const CONFIG = {
  DELAY_MIN: 8000,
  DELAY_MAX: 15000,
  POSTS_PER_SESSION: 250,
  MAX_AGE_MONTHS: 12,
  STATE_FILE: join(import.meta.dirname, 'state.json'),
  OUTPUT_FILE: join(import.meta.dirname, 'linkedin-saved-posts.json'),
  VERSION: '1.0.0'
};

// Engagement bait patterns - skip comments for these
const ENGAGEMENT_BAIT_PATTERNS = [
  /comment.{0,20}(to get|below|and i'll send|for access|to receive)/i,
  /drop a.{0,10}(comment|emoji|yes)/i,
  /dm me|send me a dm/i,
  /reply with/i,
  /type.{0,10}(yes|interested|send)/i,
  /want (this|it)\??/i,
];

// ============================================
// STATE MANAGEMENT
// ============================================
let state = {
  capturedPostIds: [],
  posts: [],
  currentIndex: 0,
  lastActivity: null
};

function loadState() {
  if (existsSync(CONFIG.STATE_FILE)) {
    try {
      const data = JSON.parse(readFileSync(CONFIG.STATE_FILE, 'utf8'));
      state = {
        capturedPostIds: data.capturedPostIds || [],
        posts: data.posts || [],
        currentIndex: data.currentIndex || 0,
        lastActivity: data.lastActivity
      };
      console.log(`[LinkedIn Saver] Loaded state: ${state.posts.length} posts captured`);
      return true;
    } catch (e) {
      console.log('[LinkedIn Saver] Could not load state, starting fresh');
    }
  }
  return false;
}

function saveState() {
  state.lastActivity = new Date().toISOString();
  writeFileSync(CONFIG.STATE_FILE, JSON.stringify(state, null, 2));
  console.log(`[LinkedIn Saver] State saved: ${state.posts.length} posts`);
}

function exportPosts() {
  const output = {
    exportedAt: new Date().toISOString(),
    version: CONFIG.VERSION,
    totalPosts: state.posts.length,
    posts: state.posts
  };
  writeFileSync(CONFIG.OUTPUT_FILE, JSON.stringify(output, null, 2));
  console.log(`[LinkedIn Saver] Exported ${state.posts.length} posts to ${CONFIG.OUTPUT_FILE}`);
}

// ============================================
// UTILITY FUNCTIONS
// ============================================
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomDelay() {
  return Math.floor(Math.random() * (CONFIG.DELAY_MAX - CONFIG.DELAY_MIN)) + CONFIG.DELAY_MIN;
}

function isEngagementBait(content) {
  if (!content) return false;
  return ENGAGEMENT_BAIT_PATTERNS.some(pattern => pattern.test(content));
}

function isPostTooOld(dateStr) {
  if (!dateStr) return false;

  // Parse relative dates like "1y", "2mo", "3w", "4d", "5h"
  const match = dateStr.match(/^(\d+)(y|mo|w|d|h|m|s)/i);
  if (!match) {
    // Try parsing as ISO date
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
      const monthsAgo = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24 * 30);
      return monthsAgo > CONFIG.MAX_AGE_MONTHS;
    }
    return false;
  }

  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();

  let months = 0;
  switch (unit) {
    case 'y': months = value * 12; break;
    case 'mo': months = value; break;
    case 'w': months = value / 4; break;
    case 'd': months = value / 30; break;
    default: months = 0;
  }

  return months > CONFIG.MAX_AGE_MONTHS;
}


// ============================================
// ASSETS DIRECTORY
// ============================================
const ASSETS_DIR = join(import.meta.dirname, 'assets');
if (!existsSync(ASSETS_DIR)) {
  mkdirSync(ASSETS_DIR, { recursive: true });
}

// ============================================
// FILE DOWNLOADER
// ============================================
async function downloadFile(url, filename) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const filePath = join(ASSETS_DIR, filename);

    const file = writeFileSync;  // We'll collect data first
    let data = [];

    protocol.get(url, { timeout: 30000 }, (response) => {
      // Handle redirects
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        downloadFile(response.headers.location, filename).then(resolve).catch(reject);
        return;
      }

      if (response.statusCode !== 200) {
        reject(new Error(`HTTP ${response.statusCode}`));
        return;
      }

      response.on('data', chunk => data.push(chunk));
      response.on('end', () => {
        try {
          writeFileSync(filePath, Buffer.concat(data));
          resolve(filePath);
        } catch (err) {
          reject(err);
        }
      });
      response.on('error', reject);
    }).on('error', reject);
  });
}

// ============================================
// ARTICLE FETCHER
// ============================================
async function fetchArticleContent(page, url) {
  // Skip certain URLs that won't have useful content
  if (!url || url.includes('linkedin.com') || url.includes('javascript:')) {
    return null;
  }

  // Open article in new tab
  const articlePage = await page.browser().newPage();

  try {
    await articlePage.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: 15000
    });

    // Wait a bit for content to render
    await sleep(2000);

    // Extract main article content
    const content = await articlePage.evaluate(() => {
      // Try common article selectors
      const selectors = [
        'article',
        '[role="main"]',
        '.post-content',
        '.article-content',
        '.entry-content',
        '.content-body',
        'main',
        '.story-body'
      ];

      for (const selector of selectors) {
        const elem = document.querySelector(selector);
        if (elem) {
          // Get text content, clean up whitespace
          return elem.innerText?.trim().substring(0, 50000);  // Limit to 50k chars
        }
      }

      // Fallback: get body text but try to exclude nav/footer
      const body = document.body;
      if (body) {
        // Remove script, style, nav, footer, header
        const clone = body.cloneNode(true);
        clone.querySelectorAll('script, style, nav, footer, header, aside').forEach(el => el.remove());
        return clone.innerText?.trim().substring(0, 50000);
      }

      return null;
    });

    // Also get the page title
    const title = await articlePage.title();

    await articlePage.close();

    return {
      title: title,
      text: content,
      fetchedAt: new Date().toISOString()
    };
  } catch (err) {
    await articlePage.close();
    throw err;
  }
}

// ============================================
// COMMENT EXPANDER
// ============================================
async function expandAllComments(page) {
  let expanded = 0;
  const maxExpansions = 50;  // Safety limit

  while (expanded < maxExpansions) {
    // Look for comment expansion buttons
    const clicked = await page.evaluate(() => {
      // Common patterns for "load more comments" buttons
      const patterns = [
        'load more comments',
        'show more comments',
        'show previous comments',
        'view more comments',
        'load previous',
        'more comments',
        'show more replies',
        'load more replies',
        'view more replies'
      ];

      // Check buttons
      const buttons = document.querySelectorAll('button, span[role="button"], div[role="button"]');
      for (const btn of buttons) {
        const text = btn.textContent?.toLowerCase() || '';
        const ariaLabel = btn.getAttribute('aria-label')?.toLowerCase() || '';

        for (const pattern of patterns) {
          if (text.includes(pattern) || ariaLabel.includes(pattern)) {
            btn.click();
            return true;
          }
        }
      }

      // Also check for "X comments" links that expand comments section
      const commentLinks = document.querySelectorAll('[aria-label*="comment"]');
      for (const link of commentLinks) {
        const label = link.getAttribute('aria-label')?.toLowerCase() || '';
        if (label.match(/^\d+\s*comments?$/) && link.tagName === 'BUTTON') {
          link.click();
          return true;
        }
      }

      return false;
    });

    if (!clicked) break;

    expanded++;
    await sleep(1500);  // Wait for comments to load
  }

  if (expanded > 0) {
    console.log(`[LinkedIn Saver] Expanded comments ${expanded}x`);
  }
}

// ============================================
// EXTRACTOR (runs in browser context)
// ============================================
async function extractPostData(page) {
  return await page.evaluate(() => {
    function getPostId() {
      const url = window.location.href;
      const postsMatch = url.match(/\/posts\/([^/?]+)/);
      if (postsMatch) return postsMatch[1];
      const activityMatch = url.match(/activity[:%3A](\d+)/);
      if (activityMatch) return activityMatch[1];
      return Date.now().toString();
    }

    function extractAuthor() {
      const author = { name: null, headline: null, profileUrl: null };

      const controlMenu = document.querySelector('[aria-label^="Open control menu for post by"]');
      if (controlMenu) {
        const match = controlMenu.getAttribute('aria-label').match(/Open control menu for post by (.+)/);
        if (match) author.name = match[1].trim();
      }

      const viewLinks = document.querySelectorAll('[aria-label^="View:"]');
      for (const elem of viewLinks) {
        if (elem.closest('[data-id*="comment"]')) continue;
        const label = elem.getAttribute('aria-label');
        const match = label.match(/View:\s*([^•]+?)(?:\s*Premium)?\s*•\s*(?:Following\s*|1st\s*|2nd\s*|3rd\s*)?(.+)/);
        if (match) {
          if (!author.name) author.name = match[1].trim();
          author.headline = match[2].trim();
          const href = elem.getAttribute('href');
          if (href && href.includes('/in/')) {
            author.profileUrl = href.startsWith('http') ? href.split('?')[0] : 'https://www.linkedin.com' + href.split('?')[0];
          }
          break;
        }
      }

      return author;
    }

    function extractContent() {
      const selectors = ['.feed-shared-update-v2__description', '.feed-shared-text', '.update-components-text'];
      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector);
        for (const elem of elements) {
          if (elem.closest('[data-id*="comment"]')) continue;
          if (elem.closest('.comments-comment-item')) continue;
          const text = elem.innerText?.trim();
          if (text && text.length > 20) return text;
        }
      }
      return null;
    }

    function extractDate() {
      const timeElem = document.querySelector('time');
      if (timeElem) {
        const datetime = timeElem.getAttribute('datetime');
        if (datetime) return datetime;
        return timeElem.innerText?.trim();
      }
      return null;
    }

    function extractEngagement() {
      const engagement = { reactions: 0, comments: 0, reposts: 0 };
      const allElements = document.querySelectorAll('[aria-label]');
      for (const elem of allElements) {
        const label = elem.getAttribute('aria-label') || '';
        const reactionsMatch = label.match(/^(\d[\d,]*)\s*reactions?$/i);
        if (reactionsMatch) engagement.reactions = parseInt(reactionsMatch[1].replace(/,/g, ''));
        const commentsMatch = label.match(/^(\d[\d,]*)\s*comments?/i);
        if (commentsMatch) engagement.comments = parseInt(commentsMatch[1].replace(/,/g, ''));
        const repostsMatch = label.match(/^(\d[\d,]*)\s*reposts?/i);
        if (repostsMatch) engagement.reposts = parseInt(repostsMatch[1].replace(/,/g, ''));
      }
      return engagement;
    }

    function extractComments() {
      const comments = [];
      const commentElements = document.querySelectorAll('[data-id*="urn:li:comment"]');

      for (const elem of commentElements) {
        const comment = { id: elem.getAttribute('data-id'), author: null, authorHeadline: null, content: null, reactions: 0 };

        const authorLink = elem.querySelector('[aria-label^="View:"]');
        if (authorLink) {
          const label = authorLink.getAttribute('aria-label');
          const match = label.match(/View:\s*([^•]+?)(?:\s*Premium)?\s*•\s*(?:\d+(?:st|nd|rd|th)\s*)?(.+)/);
          if (match) {
            comment.author = match[1].trim();
            comment.authorHeadline = match[2].trim();
          }
        }

        const contentDiv = elem.querySelector('.update-components-text');
        if (contentDiv) comment.content = contentDiv.innerText?.trim();

        if (comment.author || comment.content) comments.push(comment);
      }

      return comments;
    }

    function extractSharedArticle() {
      const articleElem = document.querySelector('[aria-label^="Open article:"]');
      if (!articleElem) return null;
      const label = articleElem.getAttribute('aria-label');
      const href = articleElem.getAttribute('href');
      const match = label.match(/Open article:\s*(.+?)(?:\s+by\s+([^,]+))?(?:,\s*graphic)?$/);
      if (match) {
        return { title: match[1].trim(), domain: match[2]?.trim() || null, url: href || null };
      }
      return null;
    }

    function extractMedia() {
      const media = [];
      const seenUrls = new Set();

      const images = document.querySelectorAll('img[src*="feedshare-shrink"], img[src*="dms/image"]');
      for (const img of images) {
        const src = img.getAttribute('src');
        if (!src || src.includes('profile-displayphoto') || seenUrls.has(src)) continue;
        seenUrls.add(src);
        media.push({ type: 'image', url: src, alt: img.getAttribute('alt') || null });
      }

      return media;
    }

    const content = extractContent();

    // Extract links from post content
    function extractLinks() {
      const links = [];
      const seenUrls = new Set();

      // Links in post content area
      const contentLinks = document.querySelectorAll('.feed-shared-text a, .update-components-text a');
      for (const link of contentLinks) {
        if (link.closest('[data-id*="comment"]')) continue;
        const href = link.getAttribute('href');
        if (href && !seenUrls.has(href) && !href.includes('linkedin.com/in/')) {
          seenUrls.add(href);
          links.push({
            url: href,
            text: link.innerText?.trim() || null
          });
        }
      }

      return links;
    }

    return {
      url: window.location.href,
      id: getPostId(),
      capturedAt: new Date().toISOString(),
      author: extractAuthor(),
      content: content,
      postedDate: extractDate(),
      engagement: extractEngagement(),
      sharedArticle: extractSharedArticle(),
      links: extractLinks(),
      media: extractMedia(),
      comments: extractComments()
    };
  });
}

// ============================================
// SCANNER (runs in browser context)
// ============================================
async function scanSavedPosts(page) {
  console.log('[LinkedIn Saver] Scanning saved posts page...');

  // Click "Show more results" button until no more posts
  let clickCount = 0;
  const maxClicks = 100;  // Safety limit

  while (clickCount < maxClicks) {
    // Scroll to bottom to make the button visible
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await sleep(1500);

    // Find and click "Show more results" button
    const clicked = await page.evaluate(() => {
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = btn.textContent?.toLowerCase() || '';
        if (text.includes('show more')) {
          btn.click();
          return true;
        }
      }
      return false;
    });

    if (!clicked) {
      console.log('[LinkedIn Saver] No more "Show more results" button found');
      break;
    }

    clickCount++;
    await sleep(2500);  // Wait for new posts to load

    const count = await page.evaluate(() => {
      return document.querySelectorAll('a[href*="/feed/update/"], a[href*="/posts/"]').length;
    });
    console.log(`[LinkedIn Saver] Clicked "Show more" ${clickCount}x, found ${count} posts so far...`);
  }

  // Extract all post links
  const postLinks = await page.evaluate(() => {
    const links = document.querySelectorAll('a[href*="/feed/update/"], a[href*="/posts/"]');
    const posts = [];
    const seenUrls = new Set();

    for (const link of links) {
      const href = link.getAttribute('href');
      if (!href) continue;

      const fullUrl = href.startsWith('http') ? href : 'https://www.linkedin.com' + href;
      if (seenUrls.has(fullUrl)) continue;
      if (!fullUrl.includes('/feed/update/') && !fullUrl.includes('/posts/')) continue;

      seenUrls.add(fullUrl);

      const activityMatch = fullUrl.match(/activity[:%3A](\d+)/);
      const postsMatch = fullUrl.match(/\/posts\/([^/?]+)/);
      const postId = activityMatch?.[1] || postsMatch?.[1] || null;

      if (postId) {
        posts.push({ url: fullUrl, id: postId });
      }
    }

    return posts;
  });

  console.log(`[LinkedIn Saver] Found ${postLinks.length} total saved posts`);
  return postLinks;
}

// ============================================
// MAIN
// ============================================
async function main() {
  console.log(`
╔═══════════════════════════════════════════════╗
║   LinkedIn Saved Posts Scraper v${CONFIG.VERSION}        ║
║   Using your Chrome profile (stealth mode)    ║
╚═══════════════════════════════════════════════╝
`);

  // Load previous state
  loadState();
  const capturedSet = new Set(state.capturedPostIds);

  // Use a local profile directory (avoids conflicts with your main Chrome)
  const localProfilePath = join(import.meta.dirname, 'chrome-profile');
  console.log(`[LinkedIn Saver] Using local profile: ${localProfilePath}`);
  console.log('[LinkedIn Saver] (Your main Chrome can stay open - this uses a separate profile)\n');

  // Launch browser with system Chrome and local profile
  console.log('[LinkedIn Saver] Launching browser...');
  const browser = await puppeteer.launch({
    headless: false,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    userDataDir: localProfilePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,900'
    ],
    defaultViewport: null
  });

  const page = await browser.newPage();

  // Navigate to saved posts
  console.log('[LinkedIn Saver] Navigating to saved posts...');
  await page.goto('https://www.linkedin.com/my-items/saved-posts/', {
    waitUntil: 'networkidle2',
    timeout: 60000
  });

  // Check if logged in
  let isLoggedIn = await page.evaluate(() => {
    return !document.querySelector('button[data-id="sign-in-form__submit-btn"]') &&
           !document.querySelector('[data-test-id="join-form"]') &&
           !window.location.href.includes('/login');
  });

  if (!isLoggedIn) {
    console.log('[LinkedIn Saver] Not logged in. Please log in manually in the browser window...');
    console.log('[LinkedIn Saver] (Your login will be saved for future runs)\n');

    // Wait for user to log in (check every 3 seconds for up to 5 minutes)
    for (let i = 0; i < 100; i++) {
      await sleep(3000);

      const currentUrl = page.url();
      if (currentUrl.includes('/my-items/saved-posts') || currentUrl.includes('/feed')) {
        isLoggedIn = true;
        break;
      }

      isLoggedIn = await page.evaluate(() => {
        return !document.querySelector('button[data-id="sign-in-form__submit-btn"]') &&
               !document.querySelector('[data-test-id="join-form"]') &&
               !window.location.href.includes('/login');
      });

      if (isLoggedIn) break;
    }

    if (!isLoggedIn) {
      console.log('[LinkedIn Saver] Login timeout. Please run the script again.');
      await browser.close();
      process.exit(1);
    }

    // Navigate to saved posts after login
    await page.goto('https://www.linkedin.com/my-items/saved-posts/', {
      waitUntil: 'networkidle2',
      timeout: 60000
    });
  }

  console.log('[LinkedIn Saver] Logged in! Scanning saved posts...');
  await sleep(2000);

  // Scan for all saved posts
  const allPosts = await scanSavedPosts(page);

  // Filter out already captured posts
  const postsToCapture = allPosts.filter(p => !capturedSet.has(p.id));
  console.log(`[LinkedIn Saver] ${postsToCapture.length} uncaptured posts (${capturedSet.size} already captured)`);

  if (postsToCapture.length === 0) {
    console.log('[LinkedIn Saver] All posts already captured!');
    exportPosts();
    await browser.close();
    return;
  }

  // Process each post
  let sessionCount = 0;

  for (const post of postsToCapture) {
    if (sessionCount >= CONFIG.POSTS_PER_SESSION) {
      console.log(`\n[LinkedIn Saver] Session limit (${CONFIG.POSTS_PER_SESSION}) reached. Run again to continue.`);
      break;
    }

    sessionCount++;
    console.log(`\n[LinkedIn Saver] Processing ${sessionCount}/${Math.min(postsToCapture.length, CONFIG.POSTS_PER_SESSION)}: ${post.id}`);

    try {
      // Navigate to post
      await page.goto(post.url, {
        waitUntil: 'networkidle2',
        timeout: 30000
      });
      await sleep(3000);  // Wait for content to load

      // Expand all comments first
      await expandAllComments(page);

      // Extract post data
      const postData = await extractPostData(page);
      postData.url = post.url;
      postData.id = post.id;

      // Check if too old
      if (isPostTooOld(postData.postedDate)) {
        console.log(`[LinkedIn Saver] Post is older than ${CONFIG.MAX_AGE_MONTHS} months. Stopping.`);
        break;
      }

      // Check for engagement bait
      if (isEngagementBait(postData.content)) {
        postData.comments = [];
        postData.commentsSkipped = true;
        postData.engagementBaitDetected = true;
      } else {
        postData.commentsSkipped = false;
        postData.engagementBaitDetected = false;
      }

      // Fetch linked article/document content if present
      const linkedUrl = postData.sharedArticle?.url;
      if (linkedUrl) {
        const isDocument = /\.(pdf|doc|docx|ppt|pptx|xls|xlsx|csv|txt)(\?|$)/i.test(linkedUrl);

        if (isDocument) {
          // Download document file
          console.log(`[LinkedIn Saver] Downloading linked document...`);
          try {
            const ext = linkedUrl.match(/\.(pdf|doc|docx|ppt|pptx|xls|xlsx|csv|txt)/i)?.[1] || 'pdf';
            const filename = `${postData.id}.${ext}`;
            const filePath = await downloadFile(linkedUrl, filename);
            postData.sharedArticle.localFile = filePath;
            console.log(`[LinkedIn Saver] ✓ Captured post + document saved`);
          } catch (err) {
            console.log(`[LinkedIn Saver] ✓ Captured post (document download failed: ${err.message})`);
            postData.sharedArticle.downloadError = err.message;
          }
        } else {
          // Fetch article content
          console.log(`[LinkedIn Saver] Fetching linked article...`);
          try {
            const articleContent = await fetchArticleContent(page, linkedUrl);
            postData.sharedArticle.content = articleContent;
            const charCount = articleContent?.text?.length || 0;
            console.log(`[LinkedIn Saver] ✓ Captured post + article (${charCount} chars)`);
          } catch (err) {
            console.log(`[LinkedIn Saver] ✓ Captured post (article fetch failed: ${err.message})`);
            postData.sharedArticle.content = null;
            postData.sharedArticle.fetchError = err.message;
          }
        }
      } else {
        const commentInfo = postData.commentsSkipped
          ? 'engagement bait - comments skipped'
          : `${postData.comments.length} comments`;
        console.log(`[LinkedIn Saver] ✓ Captured (${commentInfo})`);
      }

      // Also fetch content from any links in the post body
      if (postData.links && postData.links.length > 0) {
        console.log(`[LinkedIn Saver] Fetching ${postData.links.length} embedded link(s)...`);
        for (const link of postData.links) {
          if (!link.url || link.url.includes('linkedin.com')) continue;

          const isDocument = /\.(pdf|doc|docx|ppt|pptx|xls|xlsx|csv|txt)(\?|$)/i.test(link.url);
          try {
            if (isDocument) {
              const ext = link.url.match(/\.(pdf|doc|docx|ppt|pptx|xls|xlsx|csv|txt)/i)?.[1] || 'pdf';
              const filename = `${postData.id}-link-${postData.links.indexOf(link)}.${ext}`;
              link.localFile = await downloadFile(link.url, filename);
            } else {
              link.content = await fetchArticleContent(page, link.url);
            }
          } catch (err) {
            link.fetchError = err.message;
          }
        }
      }

      // Add to state
      state.posts.push(postData);
      state.capturedPostIds.push(postData.id);
      saveState();

    } catch (err) {
      console.log(`[LinkedIn Saver] ✗ Error: ${err.message}, skipping`);
      state.capturedPostIds.push(post.id);  // Mark as attempted
      saveState();
    }

    // Random delay
    const delay = randomDelay();
    console.log(`[LinkedIn Saver] Waiting ${(delay/1000).toFixed(1)}s...`);
    await sleep(delay);
  }

  // Export results
  console.log('\n[LinkedIn Saver] Done!');
  exportPosts();

  await browser.close();
  console.log(`[LinkedIn Saver] Browser closed. Captured ${state.posts.length} total posts.`);
}

// Run
main().catch(err => {
  console.error('[LinkedIn Saver] Fatal error:', err);
  process.exit(1);
});
