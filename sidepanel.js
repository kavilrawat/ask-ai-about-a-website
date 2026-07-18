// sidepanel.js
// API key UI removed
// const apiKeyInput = document.getElementById('apiKey');
// const saveApiKeyBtn = document.getElementById('saveApiKeyBtn');

// No API key needed for Pollinations.AI
let currentApiKey = null;
const chatHistoryDiv = document.getElementById('chat-history');
const userPromptInput = document.getElementById('user-prompt');
const sendButton = document.getElementById('send-prompt');
const loadingIndicator = document.getElementById('loading-indicator');
const errorDisplay = document.getElementById('error-display');

let currentTabId = null;
// let currentApiKey = null; // replaced by hardcoded key above
let currentUrlKey = null; // To store the URL origin key

// Track the last active tab and URL key for UX
let lastKnownTabId = null;
let lastKnownUrlKey = null;

function addMessageToChat(text, sender, isError = false, rawText = null) {
    const messageDiv = document.createElement('div');
    messageDiv.classList.add('message');
    
    if (isError) {
        messageDiv.classList.add('error-message');
        messageDiv.textContent = text;
    } else {
        messageDiv.classList.add(sender === 'user' ? 'user-message' : (sender === 'system' ? 'system-message' : 'ai-message'));
        if (sender === 'user' && rawText) {
            messageDiv.dataset.rawText = rawText; // Store raw text for regeneration
        }
        let htmlContent = text
            .replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<b>$1</b>')
            .replace(/`([^`]+?)`/g, '<code>$1</code>');

        // If sender is 'ai' and the message looks like numbered points, format as ordered list
        if (sender === 'ai' && /\b1\.\s/.test(text)) {
            // Split into points using regex to match numbers followed by dot and space
            const points = text.match(/(\d+\.\s[\s\S]*?)(?=(?:\n\d+\.|$))/g);
            if (points && points.length > 1) {
                htmlContent = '<ol>' + points.map(pt => {
                    // Apply markdown formatting to each point
                    let pointContent = pt.replace(/^\d+\.\s/, '');
                    pointContent = pointContent
                        .replace(/</g, '&lt;').replace(/>/g, '&gt;')
                        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                        .replace(/\*(.*?)\*/g, '<b>$1</b>')
                        .replace(/`([^`]+?)`/g, '<code>$1</code>');
                    return '<li>' + pointContent + '</li>';
                }).join('') + '</ol>';
            }
        } else {
            // Support for * and - bullet points as before
            htmlContent = htmlContent
                .replace(/\n\s*\*\s+(.*)/g, '<li>$1</li>')
                .replace(/\n\s*\-\s+(.*)/g, '<li>$1</li>');
            // Wrap all li elements in a ul
            htmlContent = htmlContent.replace(/(<li>.*?<\/li>)/g, '<ul>$1</ul>');
        }

        // Multi-line code blocks
        htmlContent = htmlContent.replace(/```([\s\S]*?)```/g, (match, codeContent) => {
            const lines = codeContent.split('\n');
            let langClass = '';
            let actualCode = codeContent;
            if (lines.length > 1 && /^[a-zA-Z0-9]+$/.test(lines[0].trim())) { // Check if first line is a language hint
                langClass = `language-${lines[0].trim()}`;
                actualCode = lines.slice(1).join('\n');
            }
            return `<pre><code class="${langClass}">${actualCode.trim()}</code></pre>`;
        });
        
        // Create message content
        const messageContent = document.createElement('div');
        messageContent.innerHTML = htmlContent;
        messageDiv.appendChild(messageContent);
    }
    
    chatHistoryDiv.appendChild(messageDiv);
    chatHistoryDiv.scrollTop = chatHistoryDiv.scrollHeight;
}

function showError(message) {
    errorDisplay.textContent = message;
    errorDisplay.style.display = 'block';
}

function hideError() {
    errorDisplay.style.display = 'none';
}

function showLoading(isLoading) {
    loadingIndicator.style.display = isLoading ? 'flex' : 'none';
    sendButton.disabled = isLoading;
    userPromptInput.disabled = isLoading;
}

async function handleSendPrompt(promptTextOverride = null) {
    const promptText = promptTextOverride !== null ? promptTextOverride : userPromptInput.value.trim();
    if (promptTextOverride === null) { // Only clear input if it wasn't an override (i.e., user typed it)
        userPromptInput.value = '';
        autoResizeTextarea(); // Reset textarea size
    }
    if (!promptText) return;

    // API key is always set, skip missing key check
    if (!currentUrlKey) {
        // Instead of showing an error, try to restart the side panel initialization
        await initializeSidePanel();
        return;
    }
    hideError();

    addMessageToChat(promptText, 'user', false, promptText); // Pass raw promptText
    userPromptInput.value = '';
    autoResizeTextarea();

    showLoading(true);

    try {
        console.log(`Sending ASK_AI for tabId: ${currentTabId}, urlKey: ${currentUrlKey}`);
        const response = await chrome.runtime.sendMessage({
            type: 'ASK_AI',
            payload: {
                prompt: promptText,
                tabId: currentTabId,
                apiKey: currentApiKey,
                systemInstruction: "" // Can be customized if needed
            }
        });
        
        if (response.reply) {
            addMessageToChat(response.reply, 'ai');
        } else if (response.error) {
            addMessageToChat(`Error: ${response.error}`, 'system', true);
            showError(response.error);
        } else {
            const unkErr = "Received an unexpected empty response from the background service.";
            addMessageToChat(unkErr, 'system', true);
            showError(unkErr);
        }
    } catch (error) {
        console.error("Error sending/receiving ASK_AI message from service worker:", error);
        const errorMessage = `Failed to communicate with the extension's background service: ${error.message}. Try reloading the extension or browser.`;
        addMessageToChat(errorMessage, 'system', true);
        showError(errorMessage);
    } finally {
        showLoading(false);
        userPromptInput.focus();
    }
}

// Removed loadApiKey logic; API key is always set.

// Removed saveApiKey logic; API key is always set.

function autoResizeTextarea() {
    userPromptInput.style.height = 'auto'; // Temporarily shrink to get correct scrollHeight
    let newHeight = userPromptInput.scrollHeight;
    const maxHeight = parseInt(window.getComputedStyle(userPromptInput).maxHeight, 10) || 120; // Default max height if CSS fails
    
    if (newHeight > maxHeight) {
        newHeight = maxHeight;
        userPromptInput.style.overflowY = 'auto'; // Enable scroll if max height reached
    } else {
        userPromptInput.style.overflowY = 'hidden'; // Hide scroll if not needed
    }
    userPromptInput.style.height = newHeight + 'px';
}

sendButton.addEventListener('click', handleSendPrompt);

// Removed API key input event listener
userPromptInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendPrompt();
    }
});

userPromptInput.addEventListener('input', autoResizeTextarea);

// Removed API key save button event listener

async function initializeSidePanel() {
    showLoading(true);
    chatHistoryDiv.innerHTML = ''; // Clear chat on init
    // API key is always set, no need to load


    try {
        // Try to get the tabId this side panel is associated with.
        // For side panels, chrome.tabs.getCurrent() is not available.
        // We rely on the service worker to tell us, or we query.
        console.log('Side panel is initializing. Requesting initial data from service worker.');
        const response = await chrome.runtime.sendMessage({
            type: 'SIDEPANEL_OPENED',
            payload: { tabId: null } // Let SW determine tabId if it can, or it will query
        });

        console.log('Side Panel: Response from SIDEPANEL_OPENED:', response);

        if (response.error) {
            showError(`Error initializing side panel: ${response.error}`);
            addMessageToChat(`Initialization Error: ${response.error}`, 'system', true);
            currentTabId = null;
            currentUrlKey = null;
        } else {
            currentTabId = response.tabId;
            currentUrlKey = response.urlKey;
            lastKnownTabId = response.tabId;
            lastKnownUrlKey = response.urlKey;

            if (!currentUrlKey) {
                addMessageToChat('This page type may not be supported for AI interaction (e.g., settings or new tab page). Please navigate to a webpage to begin.', 'system');
                setChatEnabled(false);
            } else if (response.history && response.history.length > 0) {
                response.history.forEach(msg => {
                    addMessageToChat(msg.parts[0].text, msg.role);
                });
                 addMessageToChat(`Chat history restored for ${currentUrlKey}.`, "system");
                setChatEnabled(true);
            } else { // urlKey exists, but no history
                addMessageToChat(`You are now chatting about: ${currentUrlKey}`, 'system');
                addMessageToChat(`Ask me anything about the content of ${currentUrlKey}!`, 'system');
                setChatEnabled(true);
            }
        }

    } catch (error) {
        console.error("Error during side panel initialization:", error);
        const initErrorMsg = `Error initializing: ${error.message}. Please try reloading the side panel or the extension.`;
        showError(initErrorMsg);
        addMessageToChat(initErrorMsg, 'system', true);
    } finally {
        showLoading(false);
        userPromptInput.focus();
        autoResizeTextarea();
    }
}

function setChatEnabled(enabled) {
    sendButton.disabled = !enabled;
    userPromptInput.disabled = !enabled;
    if (!enabled) {
        userPromptInput.blur();
    }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'URL_CHANGED_IN_TAB') {
        const { tabId: updatedTabId, newUrlKey: incomingUrlKey } = message.payload;
        if (updatedTabId === currentTabId) {
            currentUrlKey = incomingUrlKey;
            lastKnownUrlKey = incomingUrlKey;
            chatHistoryDiv.innerHTML = '';
        }
    }
});

// Listen for tab activation and re-initialize side panel if tab changes
chrome.tabs.onActivated.addListener(async (activeInfo) => {
    if (activeInfo.tabId !== lastKnownTabId) {
        // Close the side panel for the previous tab if open
        if (lastKnownTabId !== null && chrome.sidePanel && chrome.sidePanel.close) {
            chrome.sidePanel.close({ tabId: lastKnownTabId }).catch((e) => {
                console.warn('Failed to close side panel on tab switch:', e);
            });
        }
        lastKnownTabId = activeInfo.tabId;
        // When switching tabs, check if the chat is for the current tab and URL
        // If not, show a message and disable input
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.id === currentTabId && currentUrlKey) {
            setChatEnabled(true);
        } else {
            chatHistoryDiv.innerHTML = '';
            addMessageToChat(`Please close and reopen the extension to start a new session on the current page. This AI chat window can only work with one website at a time.`, 'system', true);
            setChatEnabled(false);
        }
    }
});

// Initialize the side panel when its script loads
initializeSidePanel();
