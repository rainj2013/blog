// 博客配置
const config = {
    // posts.json 带版本号防止缓存（构建时由 update-cache.js 生成）
    postsIndex: 'posts.json?v=' + (window.__POSTS_VERSION__ || ''),
    postsDir: 'posts',
    comments: {
        enabled: true,
        repo: 'rainj2013/blog',
        repoId: 'MDEwOlJlcG9zaXRvcnkxNDI0NTEyNTg=',
        category: 'General',
        categoryId: 'DIC_kwDOCH2iOs4C9zED',
        lang: 'zh-CN'
    }
};

// 获取当前域名（用于绝对路径）
const baseUrl = window.location.origin;

// SEO 辅助函数 —— 动态更新标题、描述和结构化数据
const defaultTitle = document.title;
function setPostMeta(title, excerpt, url, date, tag) {
    document.title = title + ' - ' + defaultTitle;

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
        metaDesc = document.createElement('meta');
        metaDesc.name = 'description';
        document.head.appendChild(metaDesc);
    }
    metaDesc.content = (excerpt || '').replace(/\u00A0/g, '').trim() || title;

    const oldLd = document.getElementById('json-ld-article');
    if (oldLd) oldLd.remove();

    const ld = document.createElement('script');
    ld.id = 'json-ld-article';
    ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: title,
        description: (excerpt || '').replace(/\u00A0/g, '').trim(),
        datePublished: date,
        author: {
            '@type': 'Person',
            name: 'rainj2013',
            url: 'https://github.com/rainj2013'
        },
        mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': window.location.href
        }
    });
    document.head.appendChild(ld);
}

function resetPostMeta() {
    document.title = defaultTitle;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.remove();
    const oldLd = document.getElementById('json-ld-article');
    if (oldLd) oldLd.remove();
}

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 通用 SVG 图标片段
const ICONS = {
    copy: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
    check: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
};

// DOM 元素
const postsContainer = document.getElementById('postsContainer');
const themeToggle = document.getElementById('themeToggle');
const viewToggle = document.getElementById('viewToggle');

// 应用状态
let viewMode = localStorage.getItem('viewMode') || 'card';
let allPosts = [];
let currentTagFilter = null;
let currentSearchKeyword = '';
let currentView = 'home'; // 'home' | 'post' | 'about'
const giscusThemeCache = new Map();
let tocObserver = null;

// 配置 marked.js 启用表格和其他 GFM 特性
function initMarked() {
    if (typeof marked !== 'undefined') {
        marked.use({
            gfm: true,
            tables: true,
            breaks: false,
            pedantic: false,
            sanitize: false,
            smartLists: true,
            smartypants: true,
            xhtml: false
        });
    } else {
        console.error('marked.js not loaded');
    }
}

// 初始化
async function init() {
    initMarked();
    loadTheme();
    setupEventListeners();
    initPillNavLens();
    const postsLoaded = await loadPosts();

    // 点击外部关闭分类下拉菜单
    document.addEventListener('click', (e) => {
        const tagDropdown = document.getElementById('tagDropdown');
        if (tagDropdown && !tagDropdown.contains(e.target)) {
            closeTagDropdown();
        }
    });

    // 监听浏览器前进/后退
    window.addEventListener('popstate', async (e) => {
        if (e.state && e.state.postId) {
            await openPost(e.state.postId, true);
        } else {
            const urlParams = new URLSearchParams(window.location.search);
            const postId = urlParams.get('post');
            const about = urlParams.has('about');
            if (postId) {
                await openPost(postId, true);
            } else if (about) {
                showAboutPage();
            } else {
                showHomePage();
            }
        }
    });

    // 检查初始 URL 路由
    const urlParams = new URLSearchParams(window.location.search);
    const postId = urlParams.get('post');
    const about = urlParams.has('about');
    if (postId) {
        await openPost(postId, true);
    } else if (about) {
        showAboutPage();
    } else {
        hideToc();
    }

    if (postsLoaded && typeof registerBlogTools === 'function') {
        await registerBlogTools({ getPosts: () => allPosts, readPost, openPost });
    }
}

// 加载文章列表
async function loadPosts() {
    if (!postsContainer) return false;

    postsContainer.classList.remove('posts-list');
    postsContainer.classList.add('posts-grid');
    postsContainer.innerHTML = Array(4).fill().map((_, idx) => `
        <div class="skeleton-card" ${idx === 0 ? 'style="grid-column: 1 / -1; min-height: 192px; border-radius: 28px;"' : ''}>
            <div class="post-card-inner">
                <div class="skeleton" style="height: 13px; width: 96px; margin-bottom: 14px;"></div>
                <div class="skeleton" style="height: 20px; width: 76%; margin-bottom: 12px;"></div>
                <div class="skeleton" style="height: 14px; width: 100%; margin-bottom: 8px;"></div>
                <div class="skeleton" style="height: 14px; width: 64%; margin-bottom: 16px;"></div>
                <div style="display: flex; justify-content: space-between; margin-top: auto;">
                    <div class="skeleton" style="height: 22px; width: 64px; border-radius: 999px;"></div>
                    <div class="skeleton" style="height: 30px; width: 30px; border-radius: 999px;"></div>
                </div>
            </div>
        </div>
    `).join('');

    try {
        const response = await fetch(config.postsIndex);
        if (!response.ok) {
            throw new Error('Failed to load posts index');
        }
        const data = await response.json();
        allPosts = data.posts.sort((a, b) => new Date(b.date) - new Date(a.date));
        updateHeroStats();
        renderSidebarTags();
        renderTagFilter();
        applyCurrentFilters();
        return true;
    } catch (error) {
        console.error('Error loading posts:', error);
        postsContainer.innerHTML = `
            <div class="empty-state">
                <p style="font-size: 0.98rem; font-weight: 500; color: var(--foreground);">加载文章失败，请稍后重试</p>
                <p style="font-size: 0.85rem;">${escapeHtml(error.message)}</p>
            </div>
        `;
        return false;
    }
}

function updateHeroStats() {
    const postCount = document.getElementById('heroPostCount');
    const tagCount = document.getElementById('heroTagCount');
    const sidebarTotalCount = document.getElementById('sidebarTotalCount');

    const uniqueTags = new Set(allPosts.map(post => post.tag).filter(Boolean));
    if (postCount) postCount.textContent = allPosts.length;
    if (tagCount) tagCount.textContent = uniqueTags.size;
    if (sidebarTotalCount) sidebarTotalCount.textContent = allPosts.length;
}

function getFilteredPosts() {
    let result = allPosts;
    if (currentTagFilter) {
        result = result.filter(p => p.tag === currentTagFilter);
    }
    if (currentSearchKeyword) {
        const kw = currentSearchKeyword.toLowerCase();
        result = result.filter(post =>
            [post.title, post.excerpt, post.tag].some(value => (value || '').toLowerCase().includes(kw))
        );
    }
    return result;
}

function applyCurrentFilters() {
    const matches = getFilteredPosts();
    updateFilterIndicators();
    renderPosts(matches);
}

function updateFilterIndicators() {
    const chip = document.getElementById('activeFilterChip');
    const chipText = document.getElementById('activeFilterText');
    const sectionTitle = document.getElementById('sectionTitleText');

    if (!chip || !chipText || !sectionTitle) return;

    if (currentSearchKeyword) {
        sectionTitle.textContent = '搜索结果';
        chipText.textContent = `“${currentSearchKeyword}”`;
        chip.hidden = false;
    } else if (currentTagFilter) {
        sectionTitle.textContent = currentTagFilter;
        chipText.textContent = `分类：${currentTagFilter}`;
        chip.hidden = false;
    } else {
        sectionTitle.textContent = '文章';
        chip.hidden = true;
    }

    syncSidebarActiveState();
}

function searchPosts(keyword) {
    currentSearchKeyword = keyword.trim();
    const clearBtn = document.getElementById('searchClearBtn');
    if (clearBtn) clearBtn.hidden = !currentSearchKeyword;

    if (currentSearchKeyword) {
        currentTagFilter = null;
        renderTagFilter();
    }
    applyCurrentFilters();
}

function clearAllFilters() {
    currentTagFilter = null;
    currentSearchKeyword = '';
    const searchInput = document.getElementById('searchInput');
    const clearBtn = document.getElementById('searchClearBtn');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    renderTagFilter();
    applyCurrentFilters();
}

// 渲染左侧边栏的分类列表 + 同步移动端抽屉
function renderSidebarTags() {
    const sidebarTagList = document.getElementById('sidebarTagList');
    if (!sidebarTagList) return;

    const counts = new Map();
    allPosts.forEach(p => {
        if (!p.tag) return;
        counts.set(p.tag, (counts.get(p.tag) || 0) + 1);
    });

    const sortedTags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));

    sidebarTagList.innerHTML = sortedTags.map(([tag, count]) => {
        const isActive = currentView === 'home' && currentTagFilter === tag;
        return `
            <button type="button" class="sidebar-link ${isActive ? 'active' : ''}" data-sidebar-tag="${escapeHtml(tag)}">
                <span class="sidebar-link-label">${escapeHtml(tag)}</span>
                <span class="sidebar-count">${count}</span>
            </button>
        `;
    }).join('');

    sidebarTagList.querySelectorAll('[data-sidebar-tag]').forEach(btn => {
        btn.addEventListener('click', () => {
            const tag = btn.dataset.sidebarTag;
            showHomePage(false);
            if (currentTagFilter === tag) {
                clearTagFilter();
            } else {
                filterByTag(tag);
            }
            closeMobileDrawer();
            document.getElementById('posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });

    syncMobileDrawerContent();
}

function syncSidebarActiveState() {
    const homeBtn = document.getElementById('sidebarHomeBtn');

    if (homeBtn) homeBtn.classList.toggle('active', currentView === 'home' && !currentTagFilter);

    document.querySelectorAll('[data-sidebar-tag]').forEach(btn => {
        btn.classList.toggle('active', currentView === 'home' && currentTagFilter === btn.dataset.sidebarTag);
    });

    syncMobileDrawerContent();
}

function syncMobileDrawerContent() {
    const drawerBody = document.getElementById('mobileDrawerBody');
    const sidebarNav = document.getElementById('sidebarNav');
    if (!drawerBody || !sidebarNav) return;

    const mobileNavGroup = `
        <div class="sidebar-group">
            <p class="sidebar-group-title">导航</p>
            <button type="button" class="sidebar-link ${currentView === 'home' ? 'active' : ''}" data-sidebar-action="home">
                <span class="sidebar-link-label">首页</span>
            </button>
            <button type="button" class="sidebar-link ${currentView === 'about' ? 'active' : ''}" data-sidebar-action="about">
                <span class="sidebar-link-label">关于</span>
            </button>
        </div>
    `;
    drawerBody.innerHTML = mobileNavGroup + sidebarNav.innerHTML;
    drawerBody.querySelectorAll('[data-sidebar-action]').forEach(btn => {
        btn.addEventListener('click', () => {
            handleSidebarAction(btn.dataset.sidebarAction);
            closeMobileDrawer();
        });
    });
    drawerBody.querySelectorAll('[data-sidebar-tag]').forEach(btn => {
        btn.addEventListener('click', () => {
            const tag = btn.dataset.sidebarTag;
            showHomePage(false);
            if (currentTagFilter === tag) {
                clearTagFilter();
            } else {
                filterByTag(tag);
            }
            closeMobileDrawer();
            document.getElementById('posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });
}

function handleSidebarAction(action) {
    if (action === 'home') {
        clearAllFilters();
        showHomePage();
        history.pushState(null, '', window.location.pathname);
    } else if (action === 'about') {
        showAboutPage();
        history.pushState(null, '', '?about');
    }
}

// 渲染窄屏分类下拉菜单
function renderTagFilter() {
    const tagFilterEl = document.getElementById('tagFilter');
    if (!tagFilterEl) return;

    const tags = [...new Set(allPosts.map(p => p.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));

    let html = `<button type="button" class="tag-dropdown-menu-item ${currentTagFilter === null ? 'active' : ''}" data-filter-all="true">全部 (${allPosts.length})</button>`;

    tags.forEach(tag => {
        const isActive = currentTagFilter === tag;
        html += `<button type="button" class="tag-dropdown-menu-item ${isActive ? 'active' : ''}" data-filter-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
    });

    tagFilterEl.innerHTML = html;

    tagFilterEl.querySelector('[data-filter-all]')?.addEventListener('click', () => clearTagFilter());
    tagFilterEl.querySelectorAll('[data-filter-tag]').forEach(btn => {
        btn.addEventListener('click', () => filterByTag(btn.dataset.filterTag));
    });
}

function toggleTagFilter(e) {
    e.stopPropagation();
    const tagFilterEl = document.getElementById('tagFilter');
    const tagToggle = document.getElementById('tagToggle');
    if (!tagFilterEl || !tagToggle) return;

    const isVisible = tagFilterEl.classList.toggle('visible');
    tagToggle.classList.toggle('active', isVisible);
}

function closeTagDropdown() {
    const tagFilterEl = document.getElementById('tagFilter');
    const tagToggle = document.getElementById('tagToggle');
    if (tagFilterEl) tagFilterEl.classList.remove('visible');
    if (tagToggle) tagToggle.classList.remove('active');
}

function filterByTag(tag) {
    currentTagFilter = tag;
    currentSearchKeyword = '';
    const searchInput = document.getElementById('searchInput');
    const clearBtn = document.getElementById('searchClearBtn');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    closeTagDropdown();
    renderTagFilter();
    applyCurrentFilters();
}

function clearTagFilter() {
    currentTagFilter = null;
    closeTagDropdown();
    renderTagFilter();
    applyCurrentFilters();
}

// 渲染文章列表
function getPinPriority(post) {
    if (!post || !post.pinned) return Infinity;
    return typeof post.pinned === 'number' ? post.pinned : 9999;
}

function comparePinnedOrder(a, b) {
    const pa = getPinPriority(a);
    const pb = getPinPriority(b);
    if (pa !== pb) return pa - pb;
    return new Date(b.date) - new Date(a.date);
}

function renderPosts(posts) {
    const postCountEl = document.getElementById('postCount');
    if (postCountEl) {
        postCountEl.textContent = `${posts ? posts.length : 0} 篇`;
    }

    if (!posts || posts.length === 0) {
        postsContainer.classList.remove('posts-list');
        postsContainer.classList.add('posts-grid');
        postsContainer.innerHTML = `
            <div class="empty-state">
                <p style="font-size: 0.98rem; font-weight: 500; color: var(--foreground);">没有找到匹配的文章</p>
                <p style="font-size: 0.85rem;">试试切换其他分类或清空搜索关键词。</p>
                <button type="button" class="outline-btn press" onclick="clearAllFilters()">查看全部文章</button>
            </div>
        `;
        return;
    }

    const showPinnedTop = !currentTagFilter && !currentSearchKeyword;
    const pinnedPosts = showPinnedTop ? posts.filter(p => p.pinned).sort(comparePinnedOrder) : [];
    const regularPosts = (showPinnedTop ? posts.filter(p => !p.pinned) : [...posts])
        .sort((a, b) => new Date(b.date) - new Date(a.date));

    if (viewMode === 'compact') {
        postsContainer.classList.remove('posts-grid');
        postsContainer.classList.add('posts-list');
        const ordered = [...pinnedPosts, ...regularPosts];
        let regularIdx = 0;
        postsContainer.innerHTML = ordered.map((post) => {
            const isPinned = showPinnedTop && Boolean(post.pinned);
            const indexLabel = isPinned
                ? '<span class="featured-latest-badge">精选</span>'
                : `<span class="post-list-index">${String(++regularIdx).padStart(2, '0')}</span>`;
            return `
            <article class="post-list-item ${isPinned ? 'is-pinned' : ''}" onclick="openPost('${post.id}')">
                ${indexLabel}
                <span class="post-list-title">${escapeHtml(post.title)}</span>
                <span class="post-list-date">${escapeHtml(post.date)}</span>
                <span class="post-list-tag">${escapeHtml(post.tag)}</span>
            </article>
        `;
        }).join('');
    } else {
        postsContainer.classList.remove('posts-list');
        postsContainer.classList.add('posts-grid');

        const singleSpotlight = pinnedPosts.length === 1;
        const pinnedHtml = pinnedPosts.map((post, idx) => {
            const dateFormatted = (post.date || '').replaceAll('-', '.');
            const cleanExcerpt = (post.excerpt || '').replace(/\u00A0/g, '').trim();

            if (singleSpotlight) {
                return `
                <article class="post-card post-featured" onclick="openPost('${post.id}')">
                    <div class="featured-body">
                        <div class="featured-meta-line">
                            <span class="featured-latest-badge">
                                <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5 14.9 8.4 21.4 9.3 16.7 13.9 17.8 20.4 12 17.3 6.2 20.4 7.3 13.9 2.6 9.3 9.1 8.4 12 2.5Z"/></svg>
                                <span>精选</span>
                            </span>
                            <time datetime="${escapeHtml(post.date)}">${escapeHtml(dateFormatted)}</time>
                            <span class="post-tag">${escapeHtml(post.tag)}</span>
                        </div>
                        <h3 class="post-title"><a href="?post=${encodeURIComponent(post.id)}" onclick="event.stopPropagation(); openPost('${post.id}'); return false;">${escapeHtml(post.title)}</a></h3>
                        <p class="post-excerpt">${escapeHtml(cleanExcerpt)}</p>
                    </div>
                    <div class="featured-glass-stage">
                        <div class="stage-backdrop-mark" aria-hidden="true">
                            <span class="stage-backdrop-ring"></span>
                            <span class="stage-backdrop-num">01</span>
                        </div>
                        <button type="button" class="lg-cta-btn press" onclick="event.stopPropagation(); openPost('${post.id}');">
                            <span>阅读全文</span>
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
                        </button>
                    </div>
                </article>`;
            }

            return `
            <article class="post-card post-pinned" onclick="openPost('${post.id}')">
                <div class="post-card-inner">
                    <div class="post-kicker">
                        <span class="featured-latest-badge">精选 · ${String(idx + 1).padStart(2, '0')}</span>
                        <time datetime="${escapeHtml(post.date)}">${escapeHtml(dateFormatted)}</time>
                    </div>
                    <h3 class="post-title"><a href="?post=${encodeURIComponent(post.id)}" onclick="event.stopPropagation(); openPost('${post.id}'); return false;">${escapeHtml(post.title)}</a></h3>
                    <p class="post-excerpt">${escapeHtml(cleanExcerpt)}</p>
                    <div class="post-meta">
                        <span class="post-tag">${escapeHtml(post.tag)}</span>
                        <span class="card-mini-arrow" aria-hidden="true">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
                        </span>
                    </div>
                </div>
            </article>`;
        }).join('');

        const regularHtml = regularPosts.map((post, index) => {
            const number = String(index + 1).padStart(2, '0');
            const dateFormatted = (post.date || '').replaceAll('-', '.');
            const cleanExcerpt = (post.excerpt || '').replace(/\u00A0/g, '').trim();

            return `
            <article class="post-card" onclick="openPost('${post.id}')">
                <div class="post-card-inner">
                    <div class="post-kicker">
                        <span class="post-number">${number}</span>
                        <time datetime="${escapeHtml(post.date)}">${escapeHtml(dateFormatted)}</time>
                    </div>
                    <h3 class="post-title"><a href="?post=${encodeURIComponent(post.id)}" onclick="event.stopPropagation(); openPost('${post.id}'); return false;">${escapeHtml(post.title)}</a></h3>
                    <p class="post-excerpt">${escapeHtml(cleanExcerpt)}</p>
                    <div class="post-meta">
                        <span class="post-tag">${escapeHtml(post.tag)}</span>
                        <span class="card-mini-arrow" aria-hidden="true">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
                        </span>
                    </div>
                </div>
            </article>`;
        }).join('');

        postsContainer.innerHTML = pinnedHtml + regularHtml;
    }
}

// 右侧 TOC 控制：仅在文章详情且存在 h2/h3 时展示
function hideToc() {
    disconnectTocObserver();
    const docsToc = document.getElementById('docsToc');
    const tocInner = document.getElementById('tocInner');
    if (docsToc) docsToc.hidden = true;
    if (tocInner) tocInner.innerHTML = '';
}

function buildArticleToc(postBody) {
    disconnectTocObserver();
    const docsToc = document.getElementById('docsToc');
    const tocInner = document.getElementById('tocInner');
    if (!docsToc || !tocInner || !postBody) return;

    const headings = Array.from(postBody.querySelectorAll('h2, h3'));
    if (headings.length === 0) {
        hideToc();
        return;
    }

    headings.forEach((heading, idx) => {
        if (!heading.id) {
            const slug = heading.textContent
                .trim()
                .toLowerCase()
                .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '');
            heading.id = slug ? `sec-${slug}-${idx}` : `sec-${idx}`;
        }
    });

    tocInner.innerHTML = `
        <p class="toc-heading">本页目录</p>
        <ul class="toc-list">
            ${headings.map(h => `
                <li class="toc-item ${h.tagName === 'H3' ? 'toc-h3' : ''}">
                    <a href="#${h.id}" data-toc-id="${h.id}">${escapeHtml(h.textContent.trim())}</a>
                </li>
            `).join('')}
        </ul>
    `;

    docsToc.hidden = false;

    const links = tocInner.querySelectorAll('a[data-toc-id]');
    if (links.length > 0) links[0].classList.add('active');

    links.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const target = document.getElementById(link.dataset.tocId);
            if (target) {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    });

    if ('IntersectionObserver' in window) {
        tocObserver = new IntersectionObserver((entries) => {
            const visible = entries.filter(entry => entry.isIntersecting);
            if (visible.length === 0) return;
            const activeId = visible[0].target.id;
            links.forEach(link => {
                link.classList.toggle('active', link.dataset.tocId === activeId);
            });
        }, {
            rootMargin: '-76px 0px -68% 0px',
            threshold: 0
        });

        headings.forEach(h => tocObserver.observe(h));
    }
}

function disconnectTocObserver() {
    if (tocObserver) {
        tocObserver.disconnect();
        tocObserver = null;
    }
}

// /docs/ai 风格代码块：添加顶部语言栏与一键复制按钮
function enhanceCodeBlocks(container) {
    container.querySelectorAll('pre').forEach(pre => {
        if (pre.parentElement?.classList.contains('code-block')) return;

        const code = pre.querySelector('code');
        const langMatch = code?.className.match(/language-([\w-]+)/);
        const lang = langMatch ? langMatch[1] : 'code';

        const wrapper = document.createElement('div');
        wrapper.className = 'code-block';

        const header = document.createElement('div');
        header.className = 'code-block-header';
        header.innerHTML = `
            <span class="code-block-lang">${escapeHtml(lang)}</span>
            <button type="button" class="code-copy-btn press" aria-label="复制代码" title="复制代码">
                <span class="icon-swap" aria-hidden="true">
                    <span data-shown="true">${ICONS.copy}</span>
                    <span data-shown="false">${ICONS.check}</span>
                </span>
            </button>
        `;

        const copyBtn = header.querySelector('.code-copy-btn');
        copyBtn.addEventListener('click', async () => {
            const text = (code || pre).textContent || '';
            try {
                await navigator.clipboard.writeText(text);
                triggerIconSwap(copyBtn);
            } catch (err) {
                console.warn('Copy code failed:', err);
            }
        });

        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(header);
        wrapper.appendChild(pre);
    });
}

function triggerIconSwap(btn, labelEl, doneLabel) {
    const swap = btn.querySelector('.icon-swap');
    const icons = swap ? swap.children : null;
    const prevLabel = labelEl ? labelEl.textContent : '';

    if (icons && icons.length >= 2) {
        icons[0].setAttribute('data-shown', 'false');
        icons[1].setAttribute('data-shown', 'true');
    }
    if (labelEl && doneLabel) labelEl.textContent = doneLabel;

    clearTimeout(btn._swapTimer);
    btn._swapTimer = setTimeout(() => {
        if (icons && icons.length >= 2) {
            icons[0].setAttribute('data-shown', 'true');
            icons[1].setAttribute('data-shown', 'false');
        }
        if (labelEl && doneLabel) labelEl.textContent = prevLabel;
    }, 1600);
}

// 读取文章内容
async function readPost(postId, signal) {
    const indexResponse = await fetch(config.postsIndex, { signal });
    if (!indexResponse.ok) throw new Error('Failed to load posts index');
    const indexData = await indexResponse.json();
    const post = indexData.posts.find(p => p.id === postId);
    if (!post) throw new Error('Post not found');

    const postUrl = new URL(window.location.pathname, baseUrl);
    postUrl.pathname = '/' + post.file.split('/').map(encodeURIComponent).join('/');
    if (post.hash) postUrl.searchParams.set('v', post.hash);
    const response = await fetch(postUrl, { signal });
    if (!response.ok) throw new Error('Failed to load post content');
    const markdownContent = await response.text();
    signal?.throwIfAborted();
    return { post, markdownContent };
}

async function openPost(postId, fromHistory = false, options = {}) {
    try {
        const { post, markdownContent } = await readPost(postId, options.signal);

        const currentIndex = allPosts.findIndex(p => p.id === postId);
        const prevPost = currentIndex > 0 ? allPosts[currentIndex - 1] : null;
        const nextPost = currentIndex >= 0 && currentIndex < allPosts.length - 1 ? allPosts[currentIndex + 1] : null;
        showPostPage(post, markdownContent, nextPost, prevPost);

        if (!fromHistory) {
            history.pushState({ postId: postId }, '', '?post=' + encodeURIComponent(postId));
        }
        return post;
    } catch (error) {
        if (options.throwOnError) throw error;
        console.error('Error opening post:', error);
        alert('加载文章失败：' + error.message);
    }
}

// 显示文章详情页（保留 .main / #postContainer / .post-header 供本地编辑器挂载）
function showPostPage(post, markdownContent, nextPost, prevPost) {
    currentView = 'post';

    const main = document.querySelector('.main');
    const hero = document.querySelector('.hero');
    const postsSection = document.querySelector('.posts-section');
    const aboutContainer = document.getElementById('aboutContainer');

    if (hero) hero.style.display = 'none';
    if (postsSection) postsSection.style.display = 'none';
    if (aboutContainer) aboutContainer.style.display = 'none';

    setActiveTopNav('articlesLink');
    syncSidebarActiveState();

    let postContainer = document.getElementById('postContainer');
    if (!postContainer) {
        postContainer = document.createElement('div');
        postContainer.id = 'postContainer';
        postContainer.className = 'main-inner';
        main.appendChild(postContainer);
    }

    postContainer.innerHTML = `
        <article class="post-content">
            <div class="post-header">
                <div class="post-header-top">
                    <p class="post-breadcrumb">
                        <span>${escapeHtml(post.tag)}</span>
                        <span>·</span>
                        <time datetime="${escapeHtml(post.date)}">${escapeHtml(post.date)}</time>
                    </p>
                    <div class="post-header-nav-btns">
                        ${prevPost ? `<button type="button" class="outline-btn icon-only-sm press" onclick="openPost('${prevPost.id}')" aria-label="上一篇：${escapeHtml(prevPost.title)}" title="上一篇：${escapeHtml(prevPost.title)}">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
                        </button>` : ''}
                        ${nextPost ? `<button type="button" class="outline-btn icon-only-sm press" onclick="openPost('${nextPost.id}')" aria-label="下一篇：${escapeHtml(nextPost.title)}" title="下一篇：${escapeHtml(nextPost.title)}">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                        </button>` : ''}
                    </div>
                </div>
                <h1>${escapeHtml(post.title)}</h1>
                <div class="post-action-bar">
                    <button type="button" class="outline-btn press" onclick="backToHome()">
                        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
                        <span>返回列表</span>
                    </button>
                </div>
            </div>

            <div id="postBody"></div>

            <nav class="post-nav-grid" aria-label="文章导航">
                ${prevPost ? `
                    <button type="button" class="post-nav-card press" onclick="openPost('${prevPost.id}')">
                        <span class="post-nav-label">← 上一篇</span>
                        <span class="post-nav-title">${escapeHtml(prevPost.title)}</span>
                    </button>
                ` : `
                    <button type="button" class="post-nav-card press" onclick="backToHome()">
                        <span class="post-nav-label">← 首页</span>
                        <span class="post-nav-title">返回全部文章列表</span>
                    </button>
                `}
                ${nextPost ? `
                    <button type="button" class="post-nav-card align-end press" onclick="openPost('${nextPost.id}')">
                        <span class="post-nav-label">下一篇 →</span>
                        <span class="post-nav-title">${escapeHtml(nextPost.title)}</span>
                    </button>
                ` : '<div></div>'}
            </nav>

            <section class="comments-section" aria-label="评论">
                <div class="comments-header">
                    <h2>
                        <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M8 9h8"/><path d="M8 13h5"/></svg>
                        评论
                    </h2>
                </div>
                <div id="commentsContainer" class="giscus-container"></div>
            </section>
        </article>
    `;
    postContainer.style.display = 'block';

    setPostMeta(post.title, post.excerpt, window.location.href, post.date, post.tag);

    const postBody = document.getElementById('postBody');
    if (typeof marked !== 'undefined') {
        const contentWithoutFrontmatter = markdownContent.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
        postBody.innerHTML = marked.parse(contentWithoutFrontmatter);
        wrapPostTables(postBody);
        enhanceCodeBlocks(postBody);
    } else {
        postBody.innerHTML = '<pre>' + escapeHtml(markdownContent) + '</pre>';
    }

    buildArticleToc(postBody);
    renderComments(post);
    window.scrollTo(0, 0);
}

// Giscus 评论主题加载
function getGiscusThemeFile(theme = document.documentElement.getAttribute('data-theme')) {
    const themeName = theme === 'dark' ? 'dark' : 'light';
    const version = window.__GISCUS_THEME_VERSION__ || '';
    return `${baseUrl}/assets/css/giscus-${themeName}.css${version ? '?v=' + version : ''}`;
}

async function getGiscusTheme(theme = document.documentElement.getAttribute('data-theme')) {
    const themeFile = getGiscusThemeFile(theme);

    if (giscusThemeCache.has(themeFile)) {
        return giscusThemeCache.get(themeFile);
    }

    try {
        const response = await fetch(themeFile);
        if (!response.ok) {
            throw new Error(`Failed to load Giscus theme: ${themeFile}`);
        }

        const css = await response.text();
        const dataUrl = `data:text/css;charset=utf-8,${encodeURIComponent(css)}`;
        giscusThemeCache.set(themeFile, dataUrl);
        return dataUrl;
    } catch (error) {
        console.warn(error);
        return themeFile;
    }
}

function isGiscusConfigured() {
    const comments = config.comments;
    return Boolean(comments.enabled && comments.repo && comments.repoId && comments.category && comments.categoryId);
}

async function renderComments(post) {
    const container = document.getElementById('commentsContainer');
    if (!container || !config.comments.enabled) return;

    container.innerHTML = '';

    if (!isGiscusConfigured()) {
        container.innerHTML = `
            <div class="comments-setup">
                评论组件已接入 Giscus。启用 GitHub Discussions、安装 Giscus App 后，把 categoryId 填到 main.js 即可开始使用。
            </div>
        `;
        return;
    }

    const script = document.createElement('script');
    script.src = 'https://giscus.app/client.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.setAttribute('data-repo', config.comments.repo);
    script.setAttribute('data-repo-id', config.comments.repoId);
    script.setAttribute('data-category', config.comments.category);
    script.setAttribute('data-category-id', config.comments.categoryId);
    script.setAttribute('data-mapping', 'specific');
    script.setAttribute('data-term', post.id);
    script.setAttribute('data-strict', '1');
    script.setAttribute('data-reactions-enabled', '1');
    script.setAttribute('data-emit-metadata', '0');
    script.setAttribute('data-input-position', 'bottom');
    script.setAttribute('data-theme', await getGiscusTheme());
    script.setAttribute('data-lang', config.comments.lang);
    script.setAttribute('data-loading', 'lazy');
    container.appendChild(script);
}

async function setGiscusTheme(theme) {
    const iframe = document.querySelector('iframe.giscus-frame');
    if (!iframe) return;

    iframe.contentWindow.postMessage({
        giscus: {
            setConfig: {
                theme: await getGiscusTheme(theme)
            }
        }
    }, 'https://giscus.app');
}

function wrapPostTables(container) {
    container.querySelectorAll('table').forEach(table => {
        if (table.parentElement && table.parentElement.classList.contains('table-scroll')) {
            return;
        }

        const wrapper = document.createElement('div');
        wrapper.className = 'table-scroll';
        table.parentNode.insertBefore(wrapper, table);
        wrapper.appendChild(table);
    });
}

// 导航辅助
function backToHome() {
    showHomePage();
    history.pushState(null, '', window.location.pathname);
}

function goHome() {
    clearAllFilters();
    showHomePage();
    history.pushState(null, '', window.location.pathname);
}

// 顶部悬浮胶囊滑动指示器
function movePillNavLens(targetEl) {
    const track = document.getElementById('pillNavTrack');
    const lens = document.getElementById('pillNavLens');
    if (!track || !lens || !targetEl) return;

    const trackRect = track.getBoundingClientRect();
    const elRect = targetEl.getBoundingClientRect();
    if (elRect.width === 0) return;

    lens.style.width = `${elRect.width}px`;
    lens.style.transform = `translateX(${elRect.left - trackRect.left}px)`;
    lens.classList.add('ready');
}

function initPillNavLens() {
    const track = document.getElementById('pillNavTrack');
    if (!track) return;

    const links = track.querySelectorAll('.nav-link');
    const syncToActive = () => {
        const active = track.querySelector('.nav-link.active') || links[0];
        if (active) movePillNavLens(active);
    };

    links.forEach(link => {
        link.addEventListener('pointerenter', () => movePillNavLens(link));
        link.addEventListener('focus', () => movePillNavLens(link));
    });

    track.addEventListener('pointerleave', syncToActive);
    window.addEventListener('resize', syncToActive);

    requestAnimationFrame(syncToActive);
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(syncToActive);
    }
}

function setActiveTopNav(linkId) {
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.toggle('active', link.id === linkId);
    });
    const active = document.getElementById(linkId);
    if (active) movePillNavLens(active);
}

// 主题切换
function updateThemeIcon(theme) {
    const themeIcon = document.getElementById('themeIcon');
    if (!themeIcon) return;

    if (theme === 'dark') {
        themeIcon.innerHTML = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>';
    } else {
        themeIcon.innerHTML = '<path d="M12 3a6 6 0 0 0 9 7.5A9 9 0 1 1 12 3Z"/>';
    }
}

function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateThemeIcon(newTheme);
    setGiscusTheme(newTheme);
}

function loadTheme() {
    const savedTheme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);
}

// 视图切换
function toggleViewMode() {
    viewMode = viewMode === 'card' ? 'compact' : 'card';
    localStorage.setItem('viewMode', viewMode);
    updateViewToggle();
    applyCurrentFilters();
}

function updateViewToggle() {
    if (!viewToggle) return;
    viewToggle.dataset.mode = viewMode;

    const icons = {
        card: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>',
        compact: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'
    };

    viewToggle.innerHTML = `<span class="view-switch-lens" aria-hidden="true"></span>` + Object.entries(icons).map(([mode, icon]) => `
        <button type="button" data-view="${mode}" aria-label="${mode === 'card' ? '卡片视图' : '列表视图'}" aria-pressed="${viewMode === mode}" title="${mode === 'card' ? '卡片视图' : '列表视图'}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>
        </button>`).join('');
}

// 搜索栏开关
function openSearchBar() {
    const siteSearch = document.getElementById('siteSearch');
    const searchToggle = document.getElementById('searchToggle');
    const searchInput = document.getElementById('searchInput');
    if (!siteSearch || !searchToggle || !searchInput) return;

    siteSearch.hidden = false;
    searchToggle.setAttribute('aria-expanded', 'true');
    searchInput.focus();
}

function closeSearchBar() {
    const siteSearch = document.getElementById('siteSearch');
    const searchToggle = document.getElementById('searchToggle');
    if (!siteSearch || !searchToggle) return;

    siteSearch.hidden = true;
    searchToggle.setAttribute('aria-expanded', 'false');
}

// 移动端抽屉控制
function openMobileDrawer() {
    const drawer = document.getElementById('mobileDrawer');
    const backdrop = document.getElementById('mobileDrawerBackdrop');
    const toggle = document.getElementById('mobileMenuToggle');
    if (!drawer || !backdrop) return;

    drawer.hidden = false;
    backdrop.hidden = false;
    toggle?.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
}

function closeMobileDrawer() {
    const drawer = document.getElementById('mobileDrawer');
    const backdrop = document.getElementById('mobileDrawerBackdrop');
    const toggle = document.getElementById('mobileMenuToggle');
    if (!drawer || !backdrop) return;

    drawer.hidden = true;
    backdrop.hidden = true;
    toggle?.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
}

// 设置事件监听
function setupEventListeners() {
    if (themeToggle) {
        themeToggle.addEventListener('click', toggleTheme);
    }

    if (viewToggle) {
        viewToggle.addEventListener('click', event => {
            const button = event.target.closest('[data-view]');
            if (button && button.dataset.view !== viewMode) toggleViewMode();
        });
        updateViewToggle();
    }

    const searchToggle = document.getElementById('searchToggle');
    const siteSearch = document.getElementById('siteSearch');
    const searchInput = document.getElementById('searchInput');
    const searchClearBtn = document.getElementById('searchClearBtn');

    if (searchToggle && siteSearch && searchInput) {
        searchToggle.addEventListener('click', () => {
            if (siteSearch.hidden) {
                openSearchBar();
            } else {
                closeSearchBar();
            }
        });

        searchInput.addEventListener('input', () => {
            if (currentView !== 'home') showHomePage(false);
            searchPosts(searchInput.value);
            if (searchInput.value.trim()) {
                document.getElementById('posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });

        searchClearBtn?.addEventListener('click', () => {
            searchInput.value = '';
            searchPosts('');
            searchInput.focus();
        });
    }

    document.getElementById('activeFilterChip')?.addEventListener('click', clearAllFilters);

    document.querySelectorAll('#sidebarNav [data-sidebar-action]').forEach(btn => {
        btn.addEventListener('click', () => handleSidebarAction(btn.dataset.sidebarAction));
    });

    document.getElementById('mobileMenuToggle')?.addEventListener('click', openMobileDrawer);
    document.getElementById('mobileDrawerClose')?.addEventListener('click', closeMobileDrawer);
    document.getElementById('mobileDrawerBackdrop')?.addEventListener('click', closeMobileDrawer);

    const articlesLink = document.getElementById('articlesLink');
    if (articlesLink) {
        articlesLink.addEventListener('click', (e) => {
            e.preventDefault();
            showHomePage(false);
            setActiveTopNav('articlesLink');
            document.getElementById('posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    const tagToggle = document.getElementById('tagToggle');
    if (tagToggle) {
        tagToggle.addEventListener('click', toggleTagFilter);
    }

    const homeLink = document.getElementById('homeLink');
    if (homeLink) {
        homeLink.addEventListener('click', (e) => {
            e.preventDefault();
            showHomePage();
            history.pushState(null, '', window.location.pathname);
        });
    }

    const aboutLink = document.getElementById('aboutLink');
    if (aboutLink) {
        aboutLink.addEventListener('click', (e) => {
            e.preventDefault();
            showAboutPage();
            history.pushState(null, '', '?about');
        });
    }

    // 全局快捷键：⌘K / Ctrl+K / '/' 搜索，Esc 关闭弹层
    document.addEventListener('keydown', (e) => {
        const tagName = document.activeElement?.tagName;
        const isTyping = tagName === 'INPUT' || tagName === 'TEXTAREA' || document.activeElement?.isContentEditable;

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            if (siteSearch && siteSearch.hidden) {
                openSearchBar();
            } else {
                closeSearchBar();
            }
        } else if (e.key === '/' && !isTyping) {
            e.preventDefault();
            openSearchBar();
        } else if (e.key === 'Escape') {
            closeSearchBar();
            closeTagDropdown();
            closeMobileDrawer();
        }
    });
}

// 显示首页
function showHomePage(scrollToTop = true) {
    currentView = 'home';

    const hero = document.querySelector('.hero');
    const postsSection = document.querySelector('.posts-section');
    const postContainer = document.getElementById('postContainer');
    const aboutContainer = document.getElementById('aboutContainer');

    setActiveTopNav('homeLink');
    syncSidebarActiveState();

    if (hero) hero.style.display = 'block';
    if (postsSection) postsSection.style.display = 'block';
    if (postContainer) postContainer.style.display = 'none';
    if (aboutContainer) aboutContainer.style.display = 'none';

    resetPostMeta();
    hideToc();

    if (scrollToTop) {
        window.scrollTo(0, 0);
    }
}

// 显示关于页面
function showAboutPage() {
    currentView = 'about';

    const hero = document.querySelector('.hero');
    const postsSection = document.querySelector('.posts-section');
    const postContainer = document.getElementById('postContainer');
    const main = document.querySelector('.main');

    setActiveTopNav('aboutLink');
    syncSidebarActiveState();

    if (hero) hero.style.display = 'none';
    if (postsSection) postsSection.style.display = 'none';
    if (postContainer) postContainer.style.display = 'none';

    let aboutContainer = document.getElementById('aboutContainer');
    if (!aboutContainer) {
        aboutContainer = document.createElement('div');
        aboutContainer.id = 'aboutContainer';
        aboutContainer.className = 'main-inner';
        aboutContainer.innerHTML = `
            <article class="post-content about-page">
                <div class="post-header about-header">
                    <p class="post-breadcrumb"><span>ABOUT</span><span>·</span><span>rainj2013</span></p>
                    <h1>关于</h1>
                </div>
                <div class="about-body">
                    <p class="about-intro">你好，我是 rainj2013。这是我的个人博客，主要分享技术文章、AI 工程实践、自制工具与个人思考，也会聊聊美食、游戏、汽车和育儿这些生活日常。</p>

                    <div class="about-cards-grid">
                        <div class="about-card">
                            <span class="about-card-label">Social</span>
                            <h3>GitHub</h3>
                            <p>开源项目、工具实验与博客源码。</p>
                            <a href="https://github.com/rainj2013" target="_blank" rel="noreferrer">@rainj2013 →</a>
                        </div>
                        <div class="about-card">
                            <span class="about-card-label">Contact</span>
                            <h3>电子邮箱</h3>
                            <p>欢迎技术交流、反馈建议或打个招呼。</p>
                            <a href="mailto:yangyujian25@gmail.com">yangyujian25@gmail.com</a>
                        </div>
                        <div class="about-card about-card-wechat">
                            <div class="about-wechat-copy">
                                <span class="about-card-label">WeChat</span>
                                <h3>微信公众号</h3>
                                <p>扫码关注公众号，第一时间阅读最新更新。</p>
                            </div>
                            <img src="/static/qrcode.jpg" alt="公众号二维码" class="about-qr">
                        </div>
                    </div>
                </div>
            </article>
        `;
        main.appendChild(aboutContainer);
    }
    aboutContainer.style.display = 'block';

    setPostMeta('关于', 'rainj2013 的个人博客', window.location.href, '2026', null);
    hideToc();
    window.scrollTo(0, 0);
}

// 回到顶部按钮
function initBackToTop() {
    const backToTopBtn = document.getElementById('backToTop');
    if (!backToTopBtn) return;

    window.addEventListener('scroll', () => {
        backToTopBtn.style.display = window.scrollY > 320 ? 'flex' : 'none';
    }, { passive: true });
}

// 启动
document.addEventListener('DOMContentLoaded', () => {
    init();
    initBackToTop();
});
