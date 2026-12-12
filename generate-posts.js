#!/usr/bin/env node

/**
 * 自动扫描 posts/ 目录生成 posts.json
 * 从 Markdown 文件提取元数据
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POSTS_DIR = 'posts';
const OUTPUT_FILE = 'posts.json';
const LLMS_FILE = 'llms.txt';
const SITE_URL = fs.existsSync('CNAME')
    ? 'https://' + fs.readFileSync('CNAME', 'utf-8').trim()
    : 'https://rainj2013.top';

// 计算文件的 MD5 前8位（用于缓存 busting）
function getFileHash(filepath) {
    const content = fs.readFileSync(filepath);
    return crypto.createHash('md5').update(content).digest('hex').slice(0, 8);
}

// 从 Markdown 内容提取标题（优先 frontmatter，再找 # 标题）
function extractTitle(content) {
    // 优先从 YAML frontmatter 提取
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    if (frontmatterMatch) {
        const titleMatch = frontmatterMatch[1].match(/^title:\s*["']?(.+?)["']?\s*$/m);
        if (titleMatch) return titleMatch[1].trim();
    }
    // 兜底：从内容找第一个 # 标题
    const match = content.match(/^#\s+(.+)$/m);
    return match ? match[1].trim() : '无标题';
}

// 从 Markdown 内容提取摘要（固定3行，不足补空行）
function extractExcerpt(content) {
    // 优先从 YAML frontmatter 提取 excerpt 字段
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
    if (frontmatterMatch) {
        const excerptMatch = frontmatterMatch[1].match(/^excerpt:\s*["']?(.+?)["']?\s*$/m);
        if (excerptMatch) {
            const excerpt = excerptMatch[1].trim();
            // 限制字符数
            const maxChars = 90;
            const truncated = excerpt.length > maxChars ? excerpt.slice(0, maxChars) + '...' : excerpt;
            return [truncated, '\u00A0', '\u00A0'].join('\n');
        }
    }
    // 移除 YAML frontmatter
    const noFrontmatter = content.replace(/^---[\s\S]*?\n---\n*/, '');
    // 移除标题
    const noTitle = noFrontmatter.replace(/^#\s+.+\n/m, '');
    // 找到第一个非空段落
    const paragraphs = noTitle.split('\n\n');
    let excerpt = '';
    for (const p of paragraphs) {
        const trimmed = p.trim();
        if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('```')) {
            // 移除 Markdown 标记，保留纯文本
            excerpt = trimmed
                .replace(/\*\*/g, '')
                .replace(/\*/g, '')
                .replace(/`/g, '')
                .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');
            break;
        }
    }

    if (!excerpt) {
        excerpt = '暂无摘要';
    }

    // 限制字符数（约3行的内容）
    const maxChars = 90;
    if (excerpt.length > maxChars) {
        excerpt = excerpt.slice(0, maxChars) + '...';
    }

    // 统一为3行：按换行分割，不足3行补空行
    const lines = excerpt.split('\n');
    const targetLines = 3;
    while (lines.length < targetLines) {
        lines.push('\u00A0'); // 使用不间断空格作为空行占位
    }

    return lines.slice(0, targetLines).join('\n');
}

// 从文件名或内容提取日期
function extractDate(filename, content) {
    // 尝试从文件内容找日期
    const dateMatch = content.match(/date:\s*(\d{4}-\d{2}-\d{2})/);
    if (dateMatch) return dateMatch[1];

    // 从文件名提取日期 (如: 2026-02-11-post-name.md)
    const filenameDate = filename.match(/(\d{4}-\d{2}-\d{2})/);
    if (filenameDate) return filenameDate[1];

    // 使用文件修改时间
    const stats = fs.statSync(path.join(POSTS_DIR, filename));
    return stats.mtime.toISOString().split('T')[0];
}

// 从内容提取标签
function extractTag(content) {
    const tagMatch = content.match(/tag:\s*(.+)/);
    if (tagMatch) return tagMatch[1].trim();

    // 根据内容关键词判断
    if (content.includes('技术') || content.includes('代码') || content.includes('编程')) {
        return '技术';
    } else if (content.includes('生活') || content.includes('日常')) {
        return '生活';
    }
    return '随笔';
}

// 从 frontmatter 提取置顶/精选标记（支持 pinned: true 或数字优先级 pinned: 1）
function extractPinned(content) {
    const frontmatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!frontmatterMatch) return false;
    const match = frontmatterMatch[1].match(/^(?:pinned|featured):\s*(.+?)\s*$/m);
    if (!match) return false;
    const raw = match[1].trim().toLowerCase();
    if (raw === 'true' || raw === 'yes') return true;
    const num = Number(raw);
    if (!Number.isNaN(num) && num > 0) return num;
    return false;
}

// 生成 URL 友好的 ID
function generateId(filename) {
    return filename
        .replace(/\.md$/i, '')
        .replace(/^\d{4}-\d{2}-\d{2}-/, '')  // 移除日期前缀
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')  // 非字母数字中文替换为 -
        .replace(/^-+|-+$/g, '');  // 移除首尾 -
}

// 主函数
function main() {
    console.log('🔍 扫描文章目录...');

    if (!fs.existsSync(POSTS_DIR)) {
        console.error(`❌ 目录 ${POSTS_DIR} 不存在`);
        process.exit(1);
    }

    const files = fs.readdirSync(POSTS_DIR)
        .filter(f => f.endsWith('.md'));

    console.log(`📄 找到 ${files.length} 篇文章`);

    const posts = files.map(filename => {
        const filepath = path.join(POSTS_DIR, filename);
        const content = fs.readFileSync(filepath, 'utf-8');

        const pinned = extractPinned(content);
        const post = {
            id: generateId(filename),
            title: extractTitle(content),
            excerpt: extractExcerpt(content),
            date: extractDate(filename, content),
            tag: extractTag(content),
            ...(pinned ? { pinned } : {}),
            file: path.join(POSTS_DIR, filename).replace(/\\/g, '/'),
            hash: getFileHash(filepath)
        };

        console.log(`  ✓ ${post.title} (${post.date})`);
        return post;
    }).sort((a, b) => {
        // 按发表日期排序，最新的在前；同一天按标题稳定排序
        return b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'zh-CN');
    });

    // 写入 posts.json
    const output = { posts };
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2), 'utf-8');

    // 同步生成面向 AI Agent 的 llms.txt 索引
    const llmsLines = [
        '# rainj2013 的博客',
        '',
        '> 个人博客，记录 AI 工程实践、Agent 设计、自制工具与生活日常。支持 WebMCP 与直接读取原始 Markdown 文件。',
        '',
        '## Index',
        '',
        `- [posts.json](${SITE_URL}/posts.json): 全站文章元数据索引（JSON）`,
        `- [首页](${SITE_URL}/): 博客首页`,
        `- [关于](${SITE_URL}/?about): 作者介绍与联系方式`,
        '',
        '## Posts (Markdown)',
        '',
        ...posts.map(post => {
            const cleanExcerpt = (post.excerpt || '').replace(/\u00A0/g, '').replace(/\s+/g, ' ').trim();
            const encodedFile = post.file.split('/').map(encodeURIComponent).join('/');
            return `- [${post.title}](${SITE_URL}/${encodedFile}) (${post.date} · ${post.tag}): ${cleanExcerpt}`;
        }),
        ''
    ];
    fs.writeFileSync(LLMS_FILE, llmsLines.join('\n'), 'utf-8');

    console.log(`\n✅ 已生成 ${OUTPUT_FILE} 与 ${LLMS_FILE}`);
    console.log(`📊 共 ${posts.length} 篇文章`);
}

main();
