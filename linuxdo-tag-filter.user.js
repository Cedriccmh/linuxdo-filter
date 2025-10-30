// ==UserScript==
// @name         Linux.do 标签黑名单过滤器
// @namespace    http://tampermonkey.net/
// @version      4.1.0
// @description  根据标签(tag)过滤 topics，黑名单模式。支持自动加载更多，无感浏览体验。
// @author       Cedric
// @match        *://linux.do/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=linux.do
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        unsafeWindow
// ==/UserScript==

(function() {
    'use strict';

    // 获取页面的 window 对象（Tampermonkey 隔离上下文需要使用 unsafeWindow）
    const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // --- 配置 ---
    const CONFIG_KEY = 'ld_tag_filter_config_v1';
    const FILTERED_CLASS = 'ld-tag-filtered'; // 标记已过滤的 topic
    const PROCESSED_ATTR = 'data-ld-processed'; // 标记已处理的 topic，避免重复过滤
    
    // Topic 选择器常量
    const TOPIC_SELECTORS = [
        'tr.topic-list-item',
        '.topic-list-item',
        'tbody tr[data-topic-id]'
    ];

    // --- 默认配置 ---
    const DEFAULT_CONFIG = {
        enabled: true,
        blacklist: ['抽奖'], // 默认黑名单
        debug: false, // 调试模式
        autoLoad: true // 自动加载更多
    };

    /**
     * 加载配置
     */
    function loadConfig() {
        const savedConfig = GM_getValue(CONFIG_KEY, null);
        if (savedConfig) {
            try {
                return { ...DEFAULT_CONFIG, ...JSON.parse(savedConfig) };
            } catch (e) {
                console.error('标签过滤器: 解析配置失败', e);
                return DEFAULT_CONFIG;
            }
        }
        return DEFAULT_CONFIG;
    }

    /**
     * 保存配置
     */
    function saveConfig(config) {
        GM_setValue(CONFIG_KEY, JSON.stringify(config));
    }

    let config = loadConfig();
    
    // --- 统计数据 ---
    let statistics = {
        totalTopics: 0,        // 总 topics 数
        filteredTopics: 0,     // 已过滤 topics 数
        tagStats: {}           // 每个黑名单标签的过滤统计 { 标签名: 过滤数量 }
    };

    /**
     * 调试日志
     */
    function debugLog(...args) {
        if (config.debug) {
            console.log('[标签过滤器]', ...args);
        }
    }

    /**
     * 注入 CSS 样式
     */
    function injectStyles() {
        const css = `
            /* 隐藏已过滤的 topics - 使用多个选择器确保优先级 */
            .${FILTERED_CLASS},
            tr.${FILTERED_CLASS},
            tbody tr.${FILTERED_CLASS} {
                display: none !important;
                visibility: hidden !important;
                height: 0 !important;
                overflow: hidden !important;
            }
            
            /* 优化：减少加载时的闪烁 */
            .topic-list-item:not([${PROCESSED_ATTR}]) {
                opacity: 1;
            }
        `;
        
        try {
            GM_addStyle(css);
            debugLog('✓ CSS 样式已注入');
        } catch (e) {
            console.error('[标签过滤器] ⚠ CSS 注入失败:', e);
        }
    }

    /**
     * 获取 topic 元素的所有 tags
     */
    function getTopicTags(topicElement) {
        const tags = [];
        try {
            // Discourse 论坛的 tag 选择器
            const tagElements = topicElement.querySelectorAll('.discourse-tags a.discourse-tag, .list-tags a.discourse-tag');
            tagElements.forEach(tagEl => {
                const tagText = tagEl.textContent.trim();
                if (tagText) {
                    tags.push(tagText);
                }
            });
        } catch (e) {
            console.error('标签过滤器: 获取 tags 失败', e);
        }
        return tags;
    }

    /**
     * 检查是否应该过滤该 topic
     */
    function shouldFilterTopic(tags) {
        if (!config.enabled || config.blacklist.length === 0) {
            return false;
        }
        // 检查是否有任何 tag 在黑名单中
        return tags.some(tag => config.blacklist.includes(tag));
    }

    /**
     * 过滤单个 topic
     */
    function filterTopic(topicElement) {
        // 检查是否已处理过，避免重复过滤
        const alreadyProcessed = topicElement.hasAttribute(PROCESSED_ATTR);
        
        if (alreadyProcessed) {
            return; // 已处理过，跳过
        }
        
        // 标记为已处理
        topicElement.setAttribute(PROCESSED_ATTR, 'true');
        
        const tags = getTopicTags(topicElement);
        const shouldFilter = shouldFilterTopic(tags);
        
        // 统计总 topics 数（只统计未处理过的）
        statistics.totalTopics++;
        
        if (shouldFilter) {
            // 需要过滤 - 同时使用 class 和 style 双重保险
            topicElement.classList.add(FILTERED_CLASS);
            topicElement.style.display = 'none';
            topicElement.style.visibility = 'hidden';
            
            statistics.filteredTopics++;
            
            // 统计每个标签的过滤数量
            tags.forEach(tag => {
                if (config.blacklist.includes(tag)) {
                    statistics.tagStats[tag] = (statistics.tagStats[tag] || 0) + 1;
                }
            });
            
            debugLog(`✓ 已过滤 topic，tags: [${tags.join(', ')}]`);
        }
    }

    /**
     * 主处理函数：过滤所有 topics
     */
    function filterTopics(targetNode) {
        if (!targetNode || typeof targetNode.querySelectorAll !== 'function') {
            return;
        }

        try {
            // 查找所有 topic 元素
            TOPIC_SELECTORS.forEach(selector => {
                const topics = targetNode.querySelectorAll(selector);
                topics.forEach(topic => filterTopic(topic));
            });

            // 如果 targetNode 本身就是 topic 元素
            TOPIC_SELECTORS.forEach(selector => {
                if (targetNode.matches && targetNode.matches(selector)) {
                    filterTopic(targetNode);
                }
            });

        } catch (e) {
            console.error('标签过滤器: 过滤 topics 时出错', e);
        }
    }


    /**
     * 更新配置并重载页面（参考 template.js）
     */
    function updateConfigAndReload(key, value) {
        if (config[key] === value) return;
        config[key] = value;
        saveConfig(config);
        window.location.reload();
    }

    /**
     * 添加黑名单标签
     */
    function addBlacklistTag() {
        const tag = prompt('请输入要添加到黑名单的标签：', '');
        if (tag) {
            const trimmedTag = tag.trim();
            if (trimmedTag && !config.blacklist.includes(trimmedTag)) {
                config.blacklist.push(trimmedTag);
                saveConfig(config);
                window.location.reload();
            } else if (config.blacklist.includes(trimmedTag)) {
                alert('该标签已在黑名单中！');
            }
        }
    }

    /**
     * 删除黑名单标签
     */
    function removeBlacklistTag(tag) {
        const index = config.blacklist.indexOf(tag);
        if (index > -1) {
            config.blacklist.splice(index, 1);
            saveConfig(config);
            window.location.reload();
        }
    }

    /**
     * 清空黑名单
     */
    function clearBlacklist() {
        if (confirm('确定要清空所有黑名单标签吗？')) {
            config.blacklist = [];
            saveConfig(config);
            window.location.reload();
        }
    }

    /**
     * 显示过滤统计信息
     */
    function showStatistics() {
        const filterRate = statistics.totalTopics > 0 
            ? ((statistics.filteredTopics / statistics.totalTopics) * 100).toFixed(1) 
            : 0;
        
        let message = '📊 过滤统计信息\n';
        message += '═'.repeat(30) + '\n\n';
        
        message += `📄 总 Topics 数：${statistics.totalTopics}\n`;
        message += `🚫 已过滤数量：${statistics.filteredTopics}\n`;
        message += `✅ 显示数量：${statistics.totalTopics - statistics.filteredTopics}\n`;
        message += `📈 过滤率：${filterRate}%\n\n`;
        
        if (config.blacklist.length > 0) {
            message += '─'.repeat(30) + '\n';
            message += '🏷️  各标签过滤统计：\n\n';
            
            config.blacklist.forEach(tag => {
                const count = statistics.tagStats[tag] || 0;
                const tagRate = statistics.totalTopics > 0 
                    ? ((count / statistics.totalTopics) * 100).toFixed(1) 
                    : 0;
                message += `  • ${tag}: ${count} 个 (${tagRate}%)\n`;
            });
        }
        
        message += '\n' + '─'.repeat(30) + '\n';
        message += `\n⚙️  状态：${config.enabled ? '✅ 已启用' : '❌ 已禁用'}`;
        message += `\n🔍 调试：${config.debug ? '✅ 开启' : '关闭'}`;
        
        alert(message);
    }

    /**
     * 注册菜单命令
     */
    function registerMenuCommands() {
        // 总开关
        GM_registerMenuCommand(
            `${config.enabled ? '✅' : '❌'} 启用标签过滤`, 
            () => updateConfigAndReload('enabled', !config.enabled)
        );

        // 添加黑名单标签
        GM_registerMenuCommand('➕ 添加黑名单标签', addBlacklistTag);

        // 清空黑名单
        if (config.blacklist.length > 0) {
            GM_registerMenuCommand('🗑️ 清空黑名单', clearBlacklist);
        }

        // 显示每个黑名单标签（带删除选项）
        if (config.blacklist.length > 0) {
            config.blacklist.forEach(tag => {
                GM_registerMenuCommand(
                    `❌ ${tag}`, 
                    () => {
                        if (confirm(`确定要从黑名单中删除 "${tag}" 吗？`)) {
                            removeBlacklistTag(tag);
                        }
                    }
                );
            });
        }

        // 统计信息
        GM_registerMenuCommand('📊 查看过滤统计', showStatistics);

        // 自动加载更多
        GM_registerMenuCommand(
            `${config.autoLoad ? '✅' : '  '} 自动加载更多`, 
            () => updateConfigAndReload('autoLoad', !config.autoLoad)
        );

        // 调试模式
        GM_registerMenuCommand(
            `${config.debug ? '✅' : '  '} 调试模式`, 
            () => updateConfigAndReload('debug', !config.debug)
        );
    }

    // --- 初始化 ---
    console.log('[标签过滤器] v4.1.0 初始化中...');
    debugLog('当前配置:', config);

    // 1. 初始化统计数据
    statistics.totalTopics = 0;
    statistics.filteredTopics = 0;
    statistics.tagStats = {};

    // 2. 注入 CSS 样式
    injectStyles();

    // 3. 注册菜单命令
    registerMenuCommands();

    // 4. 立即执行一次过滤
    filterTopics(document.body);
    console.log(`[标签过滤器] ✓ 初始过滤完成：已过滤 ${statistics.filteredTopics}/${statistics.totalTopics} 个 topics`);

    // 5. 使用 MutationObserver 监听动态加载的内容（即时响应，避免闪烁）
    const observer = new MutationObserver((mutationsList) => {
        for (const mutation of mutationsList) {
            if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                mutation.addedNodes.forEach(newNode => {
                    if (newNode.nodeType === 1) { // 元素节点
                        // 立即处理新加载的节点，避免闪烁
                        filterTopics(newNode);
                    }
                });
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    console.log('[标签过滤器] MutationObserver 已启动');

    // 7. 自动加载更多功能（主动调用 Discourse API）
    if (config.autoLoad) {
        let loadObserver = null;
        let lastTopicCount = 0;
        let isLoading = false;
        let discourseReady = false;
        let discourseCheckAttempts = 0;
        let topicObserver = null; // 保存 topic DOM 观察器引用
        let currentUrl = window.location.href; // 当前 URL

        /**
         * 等待 Discourse 完全加载（轮询检测）
         */
        function waitForDiscourse(callback, maxAttempts = 20) {
            discourseCheckAttempts++;
            
            // 使用 pageWindow 而不是 window
            if (pageWindow.Discourse && pageWindow.Discourse.__container__) {
                debugLog(`✓ Discourse 已加载（第 ${discourseCheckAttempts} 次检测）`);
                debugLog(`   Discourse 版本: ${pageWindow.Discourse.VERSION || '未知'}`);
                discourseReady = true;
                callback();
                return;
            }
            
            if (discourseCheckAttempts >= maxAttempts) {
                debugLog(`⚠ Discourse 加载超时（已检测 ${maxAttempts} 次，共 ${maxAttempts * 0.5} 秒）`);
                debugLog('   可能原因：1) 页面加载失败 2) Discourse 版本不兼容 3) Tampermonkey 权限问题');
                debugLog(`   调试信息：window.Discourse = ${typeof pageWindow.Discourse}`);
                return;
            }
            
            if (discourseCheckAttempts === 1) {
                debugLog(`等待 Discourse 加载...（每 0.5 秒检测一次）`);
            }
            
            // 每 500ms 检测一次
            setTimeout(() => {
                waitForDiscourse(callback, maxAttempts);
            }, 500);
        }

        /**
         * 获取 Discourse 的 topic 列表
         */
        function getDiscourseTopicList() {
            try {
                if (!pageWindow.Discourse || !pageWindow.Discourse.__container__) {
                    return null;
                }
                
                const container = pageWindow.Discourse.__container__;
                const paths = [
                    'controller:discovery.latest',
                    'controller:discovery/latest',
                    'controller:discovery.top',
                    'controller:discovery.hot'
                ];
                
                for (const path of paths) {
                    try {
                        const ctrl = container.lookup(path);
                        if (ctrl?.model?.list?.loadMore) {
                            debugLog(`✓ 获取 Discourse 列表成功 (${path})`);
                            return ctrl.model.list;
                        }
                    } catch (e) {
                        // 尝试下一个路径
                    }
                }
            } catch (e) {
                debugLog('⚠ 获取列表失败:', e.message);
            }
            
            return null;
        }

        /**
         * 主动触发 Discourse 加载更多内容
         */
        function triggerLoadMore() {
            if (isLoading) return false;

            const topicList = getDiscourseTopicList();
            if (!topicList) {
                debugLog('⚠ Discourse 列表不可用');
                return false;
            }
            
            // 检查是否还能加载更多
            if (!topicList.canLoadMore) {
                debugLog('✓ 已加载所有内容');
                return false;
            }

            // 调用 loadMore
            isLoading = true;
            const beforeCount = document.querySelectorAll('tr.topic-list-item').length;
            
            debugLog(`✓ 主动触发加载（当前 ${beforeCount} 个 topic）`);
            
            try {
                topicList.loadMore();
                
                // 延迟检测加载结果
                setTimeout(() => {
                    const afterCount = document.querySelectorAll('tr.topic-list-item').length;
                    if (afterCount > beforeCount) {
                        debugLog(`✓ 加载成功：${beforeCount} → ${afterCount} 个`);
                        lastTopicCount = afterCount;
                    }
                    isLoading = false;
                }, 2000);
                
                return true;
            } catch (e) {
                debugLog('⚠ loadMore 失败:', e.message);
                isLoading = false;
                return false;
            }
        }

        /**
         * 检查是否需要加载更多（当可见 topic 太少时）
         */
        function checkAndLoad() {
            const allTopics = document.querySelectorAll('tr.topic-list-item');
            const visibleCount = Array.from(allTopics).filter(topic => 
                !topic.classList.contains(FILTERED_CLASS) && topic.style.display !== 'none'
            ).length;

            debugLog(`可见 topic: ${visibleCount} 个`);

            if (visibleCount < 15) {
                debugLog(`⚠ topic 太少（${visibleCount} < 15），触发加载`);
                triggerLoadMore();
            }
        }

        /**
         * 监听滚动位置，提前触发加载
         */
        function setupScrollMonitor() {
            const sentinel = document.querySelector('.load-more-sentinel');
            if (!sentinel) {
                setTimeout(setupScrollMonitor, 2000);
                return;
            }

            loadObserver = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        debugLog('✓ 接近底部，触发加载');
                        triggerLoadMore();
                    }
                });
            }, {
                rootMargin: '0px 0px 800px 0px',
                threshold: 0
            });

            loadObserver.observe(sentinel);
        }

        /**
         * 清理自动加载监听器
         */
        function cleanupAutoLoad() {
            if (loadObserver) {
                loadObserver.disconnect();
                loadObserver = null;
                debugLog('✓ 清理滚动监听器');
            }
            if (topicObserver) {
                topicObserver.disconnect();
                topicObserver = null;
                debugLog('✓ 清理 topic DOM 观察器');
            }
        }

        /**
         * 初始化自动加载（在 Discourse 加载完成后）
         */
        function initAutoLoad() {
            debugLog('初始化自动加载...');
            
            // 清理旧的监听器（如果存在）
            cleanupAutoLoad();
            
            // 验证可用性
            if (!getDiscourseTopicList()) {
                debugLog('⚠ 无法获取 Discourse 列表');
                return;
            }
            
            // 初始检查
            setTimeout(checkAndLoad, 1000);
            
            // 设置滚动监听
            setupScrollMonitor();
            
            // 监听 DOM 变化
            const container = document.querySelector('.topic-list tbody, table.topic-list tbody');
            if (container) {
                topicObserver = new MutationObserver(() => {
                    setTimeout(checkAndLoad, 500);
                });
                
                topicObserver.observe(container, { childList: true, subtree: false });
                debugLog('✓ 自动加载已启动（API调用 + 提前800px触发）');
            }
        }

        /**
         * 设置自动加载
         */
        function setupAutoLoad() {
            lastTopicCount = document.querySelectorAll('tr.topic-list-item').length;
            debugLog(`初始化自动加载... 当前 ${lastTopicCount} 个 topic`);

            // 等待 Discourse 完全加载
            waitForDiscourse(() => {
                setTimeout(initAutoLoad, 1000);
            });
        }

        // 延迟启动
        setTimeout(setupAutoLoad, 1000);

        /**
         * 监听 URL 变化（SPA 路由切换）
         */
        function monitorUrlChanges() {
            // 监听 pushState 和 replaceState
            const originalPushState = history.pushState;
            const originalReplaceState = history.replaceState;

            history.pushState = function() {
                originalPushState.apply(this, arguments);
                handleUrlChange();
            };

            history.replaceState = function() {
                originalReplaceState.apply(this, arguments);
                handleUrlChange();
            };

            // 监听 popstate（浏览器前进/后退）
            window.addEventListener('popstate', handleUrlChange);
        }

        /**
         * 处理 URL 变化
         */
        function handleUrlChange() {
            const newUrl = window.location.href;
            
            // URL 没有变化，跳过
            if (newUrl === currentUrl) {
                return;
            }
            
            debugLog(`URL 变化: ${currentUrl} → ${newUrl}`);
            currentUrl = newUrl;
            
            // 检测是否回到了主页面/列表页
            const isTopicListPage = 
                newUrl.includes('/latest') || 
                newUrl.includes('/top') || 
                newUrl.includes('/hot') ||
                newUrl.match(/linux\.do\/?$/); // 主页
            
            if (isTopicListPage) {
                debugLog('✓ 检测到返回列表页，重新初始化自动加载');
                
                // 重置状态
                isLoading = false;
                discourseCheckAttempts = 0;
                
                // 延迟重新初始化，等待 DOM 更新
                setTimeout(() => {
                    if (discourseReady) {
                        // Discourse 已就绪，直接初始化
                        initAutoLoad();
                    } else {
                        // 否则等待 Discourse 就绪
                        waitForDiscourse(() => {
                            setTimeout(initAutoLoad, 1000);
                        });
                    }
                }, 1500);
            } else {
                debugLog('进入非列表页，清理自动加载监听器');
                cleanupAutoLoad();
            }
        }

        // 启动 URL 监听
        monitorUrlChanges();
    }

    console.log('[标签过滤器] 脚本初始化完成');
    console.log(`[标签过滤器] 状态: ${config.enabled ? '✅ 已启用' : '❌ 已禁用'}，黑名单: [${config.blacklist.join(', ')}]`);
    console.log(`[标签过滤器] 自动加载: ${config.autoLoad ? '✅ 已启用' : '❌ 已禁用'}`);

})();

