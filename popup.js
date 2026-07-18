// popup.js - Migrated from sidepanel.js for popup context

// Utility to get domain from URL
function getDomain(url) {
    try {
        return new URL(url).hostname;
    } catch (e) {
        return url;
    }
}

// No API key needed for Pollinations.AI
let currentApiKey = null;

let chatHistoryKey = null;
let currentDomain = null;

function addMessageToChat(text, sender, isError = false, rawText = null) {
    const chatHistoryDiv = document.getElementById('chat-history');
    const messageDiv = document.createElement('div');
    messageDiv.classList.add('message');
    if (isError) {
        messageDiv.classList.add('error-message');
        messageDiv.textContent = text;
    } else {
        messageDiv.classList.add(sender === 'user' ? 'user-message' : (sender === 'system' ? 'system-message' : 'ai-message'));
        if (sender === 'user' && rawText) {
            messageDiv.dataset.rawText = rawText;
        }
        let htmlContent = text
            .replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<b>$1</b>')
            .replace(/`([^`]+?)`/g, '<code>$1</code>');
        
        if (sender === 'ai' && /\b1\.\s/.test(text)) {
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
            htmlContent = htmlContent
                .replace(/\n\s*\*\s+(.*)/g, '<li>$1</li>')
                .replace(/\n\s*\-\s+(.*)/g, '<li>$1</li>');
            htmlContent = htmlContent.replace(/(<li>.*?<\/li>)/g, '<ul>$1<\/ul>');
        }
        htmlContent = htmlContent.replace(/```([\s\S]*?)```/g, (match, codeContent) => {
            const lines = codeContent.split('\n');
            let langClass = '';
            let actualCode = codeContent;
            if (lines.length > 1 && /^[a-zA-Z0-9]+$/.test(lines[0].trim())) {
                langClass = `language-${lines[0].trim()}`;
                actualCode = lines.slice(1).join('\n');
            }
            return `<pre><code class="${langClass}">${actualCode.trim()}</code></pre>`;
        });
        const messageContent = document.createElement('div');
        messageContent.innerHTML = htmlContent;
        messageDiv.appendChild(messageContent);
    }
    chatHistoryDiv.appendChild(messageDiv);
    chatHistoryDiv.scrollTop = chatHistoryDiv.scrollHeight;
}

function showError(message) {
    const errorDisplay = document.getElementById('error-display');
    errorDisplay.textContent = message;
    errorDisplay.style.display = 'block';
}
function hideError() {
    const errorDisplay = document.getElementById('error-display');
    errorDisplay.style.display = 'none';
}
function showLoading(isLoading) {
    const loadingIndicator = document.getElementById('loading-indicator');
    const sendButton = document.getElementById('send-prompt');
    const userPromptInput = document.getElementById('user-prompt');
    loadingIndicator.style.display = isLoading ? 'flex' : 'none';
    sendButton.disabled = isLoading;
    userPromptInput.disabled = isLoading;
}
function setChatEnabled(enabled) {
    const sendButton = document.getElementById('send-prompt');
    const userPromptInput = document.getElementById('user-prompt');
    sendButton.disabled = !enabled;
    userPromptInput.disabled = !enabled;
    if (!enabled) userPromptInput.blur();
}
function autoResizeTextarea() {
    const userPromptInput = document.getElementById('user-prompt');
    userPromptInput.style.height = 'auto';
    let newHeight = userPromptInput.scrollHeight;
    const maxHeight = parseInt(window.getComputedStyle(userPromptInput).maxHeight, 10) || 120;
    if (newHeight > maxHeight) {
        newHeight = maxHeight;
        userPromptInput.style.overflowY = 'auto';
    } else {
        userPromptInput.style.overflowY = 'hidden';
    }
    userPromptInput.style.height = newHeight + 'px';
}

async function handleSendPrompt(promptTextOverride = null) {
    const userPromptInput = document.getElementById('user-prompt');
    const promptText = promptTextOverride !== null ? promptTextOverride : userPromptInput.value.trim();
    if (promptTextOverride === null) {
        userPromptInput.value = '';
        autoResizeTextarea();
    }
    if (!promptText) return;
    hideError();
    addMessageToChat(promptText, 'user', false, promptText);
    userPromptInput.value = '';
    autoResizeTextarea();
    showLoading(true);
    try {
        // Send to background for AI reply
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
        const response = await chrome.runtime.sendMessage({
            type: 'ASK_AI',
            payload: {
                prompt: promptText,
                tabId: tab.id,
                apiKey: currentApiKey,
                systemInstruction: ""
            }
        });
        if (response.reply) {
            addMessageToChat(response.reply, 'ai');
            saveMessageToHistory(promptText, response.reply);
        } else if (response.error) {
            addMessageToChat(`Error: ${response.error}`, 'system', true);
            showError(response.error);
        } else {
            const unkErr = "Received an unexpected empty response from the background service.";
            addMessageToChat(unkErr, 'system', true);
            showError(unkErr);
        }
    } catch (error) {
        const errorMessage = `Failed to communicate with the extension's background service: ${error.message}. Try reloading the extension or browser.`;
        addMessageToChat(errorMessage, 'system', true);
        showError(errorMessage);
    } finally {
        showLoading(false);
        userPromptInput.focus();
    }
}

function saveMessageToHistory(userMsg, aiMsg) {
    if (!chatHistoryKey) return;
    chrome.storage.local.get([chatHistoryKey], (result) => {
        let history = result[chatHistoryKey] || [];
        history.push(`You: ${userMsg}`);
        history.push(`AI: ${aiMsg}`);
        chrome.storage.local.set({[chatHistoryKey]: history});
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    currentDomain = getDomain(tab.url);
    chatHistoryKey = `chat_history_${currentDomain}`;
    const chatHistoryDiv = document.getElementById('chat-history');
    const restoredMsgDiv = document.getElementById('restored-message');
    const userPromptInput = document.getElementById('user-prompt');
    const sendButton = document.getElementById('send-prompt');
    const loadingIndicator = document.getElementById('loading-indicator');

    // Restore chat history
    chrome.storage.local.get([chatHistoryKey], (result) => {
        if (result[chatHistoryKey] && result[chatHistoryKey].length > 0) {
            restoredMsgDiv.textContent = `Chat history restored for ${currentDomain}`;
            restoredMsgDiv.style.display = 'block';
            result[chatHistoryKey].forEach(msg => {
                // Simple role detection for display
                if (msg.startsWith('You: ')) {
                    addMessageToChat(msg.replace('You: ', ''), 'user');
                } else if (msg.startsWith('AI: ')) {
                    addMessageToChat(msg.replace('AI: ', ''), 'ai');
                } else {
                    addMessageToChat(msg, 'system');
                }
            });
        } else {
            addMessageToChat(`You are now chatting about: ${currentDomain}`, 'system');
            addMessageToChat(`Ask me anything about the content of ${currentDomain}!`, 'system');
        }
        setChatEnabled(true);
    });

    sendButton.addEventListener('click', () => handleSendPrompt());
    userPromptInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendPrompt();
        }
    });
    userPromptInput.addEventListener('input', autoResizeTextarea);
});
