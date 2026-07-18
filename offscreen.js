
// offscreen.js
console.log('Offscreen document loaded.');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'OFFSCREEN_API_CALL') {
        console.log('Offscreen document received API call request:', message.payload.url);
        
        fetch(message.payload.url, message.payload.options)
            .then(async response => {
                // Pollinations.AI returns plain text responses
                const responseBody = await response.text();

                if (!response.ok) {
                    console.error('API Error in Offscreen - Status:', response.status, 'Body:', responseBody);
                    let errorMsg = `API Error: ${response.status} ${response.statusText}`;
                    if (responseBody && responseBody.length > 0 && responseBody.length < 500) {
                        errorMsg += ` - ${responseBody}`;
                    }
                    throw new Error(errorMsg);
                }
                return responseBody; // Return text response
            })
            .then(data => {
                console.log('Offscreen API call successful, sending data back:', data);
                sendResponse({ data: data });
            })
            .catch(error => {
                console.error('Offscreen API call failed:', error);
                sendResponse({ error: error.message || 'Failed to fetch from offscreen due to an unknown error.' });
            });
        return true; // Indicates async response
    }
});
