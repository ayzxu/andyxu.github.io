/* chessIntroSkip — when a key press skips the chess challenge (ChessIntro.tsx). */

/** Whether a key press skips the challenge, which began at `began`
    (performance.now()). Not the very press that sat you down: this listener
    goes on the window while that keydown is still on its way up to it, so
    it hears it too, and the challenge was over as it began. Nor that key
    still held, repeating. */
export const skips = (e: { repeat: boolean; timeStamp: number }, began: number) => !e.repeat && e.timeStamp > began;
