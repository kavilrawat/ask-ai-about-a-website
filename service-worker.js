// service-worker.js

const POLLINATIONS_API_BASE = "https://text.pollinations.ai/";
const MAX_CONTENT_CHARS = 2000; // Reduced to fit URL length limits
const MAX_URL_LENGTH = 8000; // Conservative URL length limit

let urlChatHistories = {}; // Store chat histories per URL origin
let offscreenDocumentPath = 'offscreen.html';
let activeTabUrlKeys = {}; // Stores the last known URL key for each tabId

async function hasOffscreenDocument() {
    // @ts-ignore
    if (chrome.offscreen.hasDocument) {
        // @ts-ignore
        return await chrome.offscreen.hasDocument();
    }
    const matchedClients = await clients.matchAll();
    return matchedClients.some(
        (c) => c.url === chrome.runtime.getURL(offscreenDocumentPath)
    );
}

async function setupOffscreenDocument() {
    console.log('Attempting to setup offscreen document.');
    if (!(await hasOffscreenDocument())) {
        console.log('Offscreen document does not exist, creating...');
        // @ts-ignore
        await chrome.offscreen.createDocument({
            url: offscreenDocumentPath,
            reasons: [chrome.offscreen.Reason.BLOBS, chrome.offscreen.Reason.DOM_PARSER],
            justification: 'Required to make network requests (fetch) to external APIs like Pollinations.AI, as service workers have restrictions.',
        }).then(() => console.log('Offscreen document created successfully.'))
          .catch(error => console.error('Error creating offscreen document:', error));
    } else {
        console.log('Offscreen document already exists.');
    }
}

chrome.runtime.onInstalled.addListener(async (details) => {
    console.log('Extension installed or updated:', details.reason);
    await setupOffscreenDocument();
    chrome.contextMenus.create({
        id: "ask-ai-sidepanel",
        title: "Ask AI about this page",
        contexts: ["page", "selection"]
    });
    console.log('Context menu created.');
    // Clear stored URL keys on install/update to start fresh
    activeTabUrlKeys = {};
});

chrome.runtime.onStartup.addListener(async () => {
    console.log('Extension startup.');
    await setupOffscreenDocument();
    // Clear stored URL keys on startup
    activeTabUrlKeys = {};
});

chrome.tabs.onRemoved.addListener((tabId) => {
    delete activeTabUrlKeys[tabId];
    console.log(`Cleared stored URL key for removed tabId: ${tabId}`);
});

function getUrlKeyForTab(tab) {
    if (tab && tab.url) {
        try {
            const parsedUrl = new URL(tab.url);
            if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
                return parsedUrl.origin;
            }
        } catch (e) {
            console.warn(`Could not parse URL for key: ${tab.url}`, e);
        }
    }
    return null;
}

async function getPageContent(tabId) {
    console.log(`Getting page content for tabId: ${tabId}`);
    try {
        const results = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            function: () => {
                function extractPageTextInternal() {
                    const unwantedTags = ['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'NAV', 'FOOTER', 'ASIDE', 'IFRAME', 'FORM', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'CANVAS', 'VIDEO', 'AUDIO', 'MAP', 'OBJECT', 'EMBED'];
                    let textContent = '';
                    let nodesProcessed = 0;

                    try {
                        const walker = document.createTreeWalker(
                            document.body,
                            NodeFilter.SHOW_TEXT,
                            {
                                acceptNode: function(node) {
                                    if (!node.parentElement) return NodeFilter.FILTER_REJECT;
                                    
                                    const style = window.getComputedStyle(node.parentElement);
                                    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' || parseFloat(style.height) === 0 || parseFloat(style.width) === 0) {
                                        return NodeFilter.FILTER_REJECT;
                                    }
                                    if (node.parentElement.closest('[aria-hidden="true"]')) {
                                        return NodeFilter.FILTER_REJECT;
                                    }
                                    if (unwantedTags.includes(node.parentElement.tagName.toUpperCase()) || node.parentElement.closest(unwantedTags.join(','))) {
                                        return NodeFilter.FILTER_REJECT;
                                    }
                                    if (!node.nodeValue || node.nodeValue.trim().length < 3) { // Ignore very short text nodes
                                        return NodeFilter.FILTER_REJECT;
                                    }
                                    return NodeFilter.FILTER_ACCEPT;
                                }
                            },
                            // @ts-ignore
                            false 
                        );

                        let node;
                        while ((node = walker.nextNode()) && textContent.length < 1000000) { // Increased limit slightly
                            textContent += node.nodeValue.trim() + ' ';
                            nodesProcessed++;
                        }
                        
                    } catch (e) {
                        console.warn("TreeWalker failed during page content extraction:", e);
                        textContent = document.body.innerText || document.documentElement.innerText || '';
                    }
                    
                    // Fallback if TreeWalker yields too little content but body.innerText is substantial
                    if (textContent.trim().length < 500) {
                         const fallbackText = document.body.innerText || document.documentElement.innerText || '';
                         if (fallbackText.trim().length > textContent.trim().length + 200) { // Only if significantly more
                            textContent = fallbackText;
                            console.log("Used fallback to body.innerText for content extraction.");
                         }
                    }
                    
                    console.log(`Content extraction: Processed ${nodesProcessed} nodes. Initial length: ${textContent.length}`);
                    return textContent.replace(/\s\s+/g, ' ').trim();
                }
                return extractPageTextInternal();
            }
        });
        if (results && results.length > 0 && results[0].result) {
            let content = results[0].result;
            console.log(`Raw page content length: ${content.length}`);
            if (content.length > MAX_CONTENT_CHARS) {
                content = content.substring(0, MAX_CONTENT_CHARS);
                console.log(`Page content truncated to: ${content.length}`);
            }
            return content;
        }
        console.warn('No content extracted from page.');
        return "";
    } catch (error) {
        console.error("Error executing script to get page content:", error);
        return "";
    }
}

async function callPollinationsAI(systemInstructionText, pageContent, history, userPrompt, urlKey) {
    console.log(`Calling Pollinations.AI for urlKey: ${urlKey}. Prompt length: ${userPrompt.length}, Page content length: ${pageContent.length}, History items: ${history.length}`);
    
    // Truncate page content to fit URL length limits
    let truncatedContent = pageContent;
    if (truncatedContent.length > MAX_CONTENT_CHARS) {
        truncatedContent = truncatedContent.substring(0, MAX_CONTENT_CHARS) + "... [content truncated]";
    }
    
    // Build a concise context
    let contextText = `Webpage: ${urlKey}\nContent: ${truncatedContent}\n\n`;
    
    // Add recent history (limit to last 2 exchanges to keep URL short)
    if (history && history.length > 0) {
        const recentHistory = history.slice(-4); // Last 2 exchanges (4 messages)
        contextText += "Recent conversation:\n";
        recentHistory.forEach(msg => {
            if (msg.role === 'user') {
                contextText += `User: ${msg.parts[0].text.substring(0, 200)}${msg.parts[0].text.length > 200 ? '...' : ''}\n`;
            } else if (msg.role === 'model') {
                contextText += `AI: ${msg.parts[0].text.substring(0, 200)}${msg.parts[0].text.length > 200 ? '...' : ''}\n`;
            }
        });
        contextText += "\n";
    }
    
    // Create a concise prompt
    const fullPrompt = `Analyze this webpage and answer the user's question. Be concise and factual.\n\n${contextText}Question: ${userPrompt}`;
    
    // Check URL length and truncate if necessary
    let encodedPrompt = encodeURIComponent(fullPrompt);
    let apiUrl = `${POLLINATIONS_API_BASE}${encodedPrompt}`;
    
    // If URL is too long, further truncate the content
    while (apiUrl.length > MAX_URL_LENGTH && truncatedContent.length > 500) {
        truncatedContent = truncatedContent.substring(0, truncatedContent.length - 200) + "... [content truncated]";
        const newContextText = `Webpage: ${urlKey}\nContent: ${truncatedContent}\n\nQuestion: ${userPrompt}`;
        encodedPrompt = encodeURIComponent(newContextText);
        apiUrl = `${POLLINATIONS_API_BASE}${encodedPrompt}`;
    }
    
    console.log(`Final URL length: ${apiUrl.length} characters`);

    console.log("Sending request to Pollinations.AI via offscreen document.");
    try {
        await setupOffscreenDocument(); // Ensure it's ready
        
        const offscreenResponse = await chrome.runtime.sendMessage({
            type: 'OFFSCREEN_API_CALL',
            payload: {
                url: apiUrl,
                options: {
                    method: 'GET',
                    headers: { 'Accept': 'text/plain' }
                }
            }
        });

        console.log('Response from offscreen document:', offscreenResponse);

        if (offscreenResponse.error) {
            console.error('Error from offscreen API call:', offscreenResponse.error);
            return { error: `API Call Failed: ${offscreenResponse.error}` };
        }
        
        const responseText = offscreenResponse.data;

        if (responseText && typeof responseText === 'string' && responseText.trim().length > 0) {
            return { text: responseText.trim() };
        }
        
        console.error('Invalid or empty response from Pollinations.AI:', responseText);
        return { error: 'Received an invalid or empty response from the AI.' };

    } catch (error) {
        console.error('Error sending message to offscreen document or during API call:', error);
        if (error.message && (error.message.includes("Could not establish connection") || error.message.includes("No matching signature") || error.message.includes("Error sending request to offscreen document") )) {
             await setupOffscreenDocument(); // Attempt to re-establish
             return { error: 'Failed to communicate with the processing service. Please try again. If the issue persists, re-open the side panel or restart the browser.' };
        }
        return { error: `Network or internal error: ${error.message}` };
    }
}

chrome.action.onClicked.addListener(async (tab) => {
    console.log('Action clicked for tab:', tab);
    let currentTabId = tab.id;
    if (!currentTabId) {
        console.log('Tab ID is missing from action.onClicked, querying active tab.');
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab && activeTab.id) {
            currentTabId = activeTab.id;
        } else {
            console.error('Could not determine active tab ID to open side panel.');
            return;
        }
    }
    console.log('Opening side panel for tab ID:', currentTabId);
    // @ts-ignore
    await chrome.sidePanel.open({ tabId: currentTabId });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "ask-ai-sidepanel" && tab && tab.id) {
        console.log('Context menu clicked, opening side panel for tab ID:', tab.id);
        // @ts-ignore
        await chrome.sidePanel.open({ tabId: tab.id });
    }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Service worker received message:', message.type, 'from', sender.tab ? 'tab ' + sender.tab.id : (sender.id ? `extension id ${sender.id}` : 'extension/unknown'));

    if (message.type === 'ASK_AI') {
        (async () => {
            const { prompt, tabId, apiKey, systemInstruction } = message.payload;
            if (!tabId) {
                sendResponse({ error: 'Tab ID is missing.' }); return;
            }
            // API key is always present, skip missing key check

            let tab;
            try {
                 tab = await chrome.tabs.get(tabId);
            } catch(e) {
                console.error(`Failed to get tab ${tabId}: ${e.message}`);
                sendResponse({ error: `Failed to access current tab information. It might be closed or inaccessible.`});
                return;
            }
            
            const urlKey = getUrlKeyForTab(tab);
            activeTabUrlKeys[tabId] = urlKey; // Ensure this is up-to-date

            if (!urlKey) {
                sendResponse({ error: 'Cannot process AI request for this type of page (e.g., system pages or invalid URLs).' });
                return;
            }

            const pageContent = await getPageContent(tabId);
            if (!urlChatHistories[urlKey]) {
                urlChatHistories[urlKey] = [];
            }
            
            // Create a temporary history for the API call to avoid sending the current prompt as history
            const historyForApi = [...urlChatHistories[urlKey]];
            
            const aiResponse = await callPollinationsAI(systemInstruction, pageContent, historyForApi, prompt, urlKey);

            if (aiResponse.text) {
                // Add user prompt and AI response to the persistent history *after* successful call
                urlChatHistories[urlKey].push({ role: 'user', parts: [{ text: prompt }] });
                urlChatHistories[urlKey].push({ role: 'model', parts: [{ text: aiResponse.text }] });
                sendResponse({ reply: aiResponse.text });
            } else {
                // Do not add user prompt to history if AI call failed
                sendResponse({ error: aiResponse.error || 'Unknown error from AI.' });
            }
        })();
        return true; 
    } 
    else if (message.type === 'SIDEPANEL_OPENED') {
        (async () => {
            let { tabId } = message.payload;
            if (!tabId) {
                 console.warn("SIDEPANEL_OPENED called without tabId, attempting to query active tab.");
                const [activeTabQuery] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (activeTabQuery && activeTabQuery.id) {
                    tabId = activeTabQuery.id;
                     console.log("Using active tab for SIDEPANEL_OPENED:", tabId);
                } else {
                    sendResponse({ error: "Could not determine active tab for history.", history: [], apiKey: null, tabId: null, urlKey: null });
                    return;
                }
            }
            
            let tab;
            try {
                 tab = await chrome.tabs.get(tabId);
            } catch(e) {
                console.error(`Failed to get tab ${tabId} for SIDEPANEL_OPENED: ${e.message}`);
                sendResponse({ error: `Failed to access tab information for tab ${tabId}.`, history: [], apiKey: null, tabId: tabId, urlKey: null });
                return;
            }

            const urlKey = getUrlKeyForTab(tab);
            activeTabUrlKeys[tabId] = urlKey; // Crucial: update the service worker's knowledge of this tab's URL key
            const history = urlKey ? (urlChatHistories[urlKey] || []) : [];
            // No API key needed for Pollinations.AI
            console.log(`SIDEPANEL_OPENED for tab ${tabId}, urlKey: ${urlKey}. History length: ${history.length}`);
            sendResponse({ history: history, apiKey: null, tabId: tabId, urlKey: urlKey });
        })();
        return true;
    }
    else if (message.type === 'CLEAR_HISTORY') {
        (async () => {
            const { tabId } = message.payload;
            if (tabId) {
                 let tab;
                 try {
                    tab = await chrome.tabs.get(tabId);
                 } catch (e) {
                     sendResponse({ success: false, message: 'Failed to get tab info to clear history.' });
                     return;
                 }
                const urlKey = getUrlKeyForTab(tab);
                if (urlKey && urlChatHistories[urlKey]) {
                    urlChatHistories[urlKey] = [];
                    console.log(`Chat history cleared for urlKey: ${urlKey} (tabId: ${tabId})`);
                    sendResponse({ success: true, message: 'Chat history cleared for this website.' });
                } else {
                    sendResponse({ success: false, message: 'No history to clear for this website or invalid URL.' });
                }
            } else {
                 sendResponse({ success: false, message: 'Invalid tabId for clearing history.' });
            }
        })();
        return true;
    }
    else if (message.type === 'CLOSE_SIDEPANEL') {
        const { tabId } = message.payload;
        if (chrome.sidePanel && chrome.sidePanel.close) {
            chrome.sidePanel.close({ tabId }).catch((e) => {
                console.warn('Failed to close side panel from service worker:', e);
            });
        }
        sendResponse({ success: true });
        return true;
    }
    return true; 
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    // We are interested if the URL changes OR if the tab has finished loading (for initial loads or SPA transitions)
    // and the tab is the one that is active in its window (to avoid too many background updates if side panel isn't global)
    // However, side panel IS per tab, so active status of tab is less relevant for if *this specific tab's side panel* should update.
    // The key is whether *this tab's URL key changed*.
    if (changeInfo.url || changeInfo.status === 'complete') {
        const newUrlKey = getUrlKeyForTab(tab); 
        const previousUrlKey = activeTabUrlKeys[tabId];

        // Only proceed if the URL key has actually changed, 
        // OR if it's the first time we're seeing this tab complete (e.g. initial load and previousUrlKey was undefined)
        if (newUrlKey !== previousUrlKey || (changeInfo.status === 'complete' && previousUrlKey === undefined && newUrlKey !== undefined)) {
            console.log(`SW: Tab ${tabId} updated. Prev Key: ${previousUrlKey}, New URL: ${tab.url}, New Key: ${newUrlKey}. Status: ${tab.status}, ChangeInfo URL: ${changeInfo.url || 'N/A'}`);
            activeTabUrlKeys[tabId] = newUrlKey; // Update stored key for this tab

            const historyForNewUrl = newUrlKey ? (urlChatHistories[newUrlKey] || []) : [];
            
            try {
                 // This message is broadcast; sidepanel.js instances will filter by tabId
                 await chrome.runtime.sendMessage({
                    type: 'URL_CHANGED_IN_TAB',
                    payload: {
                        tabId: tabId,
                        history: historyForNewUrl,
                        newUrlKey: newUrlKey 
                    }
                });
                console.log(`SW: Sent URL_CHANGED_IN_TAB for tab ${tabId} with newUrlKey: ${newUrlKey}`);
            } catch(e) {
                if (e.message.includes("Could not establish connection") || e.message.includes("Receiving end does not exist")) {
                    // This is expected if the side panel for this specific tab isn't open.
                    // console.log(`SW: Side panel for tab ${tabId} not listening or closed. No update sent for URL change.`);
                } else {
                    console.warn(`SW: Error sending URL_CHANGED_IN_TAB message for tab ${tabId}:`, e);
                }
            }
        } else if (newUrlKey === previousUrlKey && changeInfo.status === 'complete') {
            // URL key didn't change but tab finished loading. Log for observation, but no message needed if key is same.
            // console.log(`SW: Tab ${tabId} finished loading, URL key ${newUrlKey} remains unchanged.`);
        }
    }
});

console.log('Service worker loaded and listeners attached. Using Pollinations.AI API.');
console.log('To debug, open service worker console and then open the side panel on a webpage.');
