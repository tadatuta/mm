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
                    // If we just filled a chunk exactly or near exactly, push it
                    if (chunk.length < limit || remainingLine.length === chunk.length) {
                        currentChunk = chunk;
                    } else {
                        chunks.push(chunk);
                    }
                    remainingLine = remainingLine.substring(limit);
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
