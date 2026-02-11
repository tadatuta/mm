/**
 * Splits a long message into chunks that fit within the specified limit.
 * Tries to split at newlines to preserve readability and structure.
 * 
 * @param text The text to split.
 * @param limit The maximum number of characters per chunk (default 4096).
 * @returns An array of string chunks.
 */
export function splitMessage(text: string, limit: number = 4096): string[] {
    if (text.length <= limit) return [text];

    const chunks: string[] = [];
    let currentChunk = '';

    const lines = text.split('\n');

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        // +1 for the newline that was removed by split (except maybe the last one, but safe to overestimate slightly)
        // actually we should rejoin with \n
        const potentialLength = currentChunk.length + line.length + 1;

        if (potentialLength <= limit) {
            currentChunk += (currentChunk ? '\n' : '') + line;
        } else {
            // If the chunk is not empty, push it
            if (currentChunk) {
                chunks.push(currentChunk);
                currentChunk = '';
            }

            // If the line itself is bigger than limit, we must split it hard
            if (line.length > limit) {
                // Split long line
                let remainingLine = line;
                while (remainingLine.length > 0) {
                    const chunk = remainingLine.substring(0, limit);
                    remainingLine = remainingLine.substring(limit);
                    if (remainingLine.length > 0) {
                        // More remains — push this full chunk
                        chunks.push(chunk);
                    } else {
                        // Last piece — keep as currentChunk for potential merging with next line
                        currentChunk = chunk;
                    }
                }
            } else {
                currentChunk = line;
            }
        }
    }

    if (currentChunk) {
        chunks.push(currentChunk);
    }

    return chunks;
}

/**
 * Escapes special characters for Telegram's Markdown (legacy) parse mode.
 * Characters escaped: _ * [ ] ` \
 */
export function escapeMarkdown(text: string): string {
    if (!text) return '';
    return text.replace(/([_*[\]`\\])/g, '\\$1');
}

/**
 * Sanitizes LLM-generated text (CommonMark) for Telegram's Markdown (legacy) parse mode.
 * 1. Preserves fenced code blocks and inline code.
 * 2. Preserves standard Markdown links.
 * 3. Converts **bold** to *bold*.
 * 4. Escapes special characters in regular text portions.
 */
export function sanitizeForTelegram(text: string): string {
    if (!text) return '';

    // Split by code blocks, inline code, or links
    // Capturing group in split includes the separator in the result array
    const parts = text.split(/(```[\s\S]*?```|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);

    return parts.map(part => {
        // If it looks like code or a link, return as is
        if (part.startsWith('```') || part.startsWith('`') || (part.startsWith('[') && part.includes(']('))) {
            return part;
        }

        // Otherwise sanitize regular text
        let sanitized = part;

        // Replace bullet points (* or -) at the start of lines with • to avoid Markdown conflicts
        sanitized = sanitized.replace(/(^|\n)\s*[*-](?=\s)/g, '$1•');

        // Convert **bold** to *bold*
        sanitized = sanitized.split('**').join('*');

        // Escape special chars that might confuse the parser
        // We escape: _ (to avoid partial italics), [ ] (to avoid broken links)
        // We preserve * checks because we just converted ** to * and we want bold to work
        sanitized = sanitized.replace(/([_[\]])/g, '\\$1');

        return sanitized;
    }).join('');
}
