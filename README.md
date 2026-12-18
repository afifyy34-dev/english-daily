# Afify English Plan

A five-chapter, twenty-lesson English course for workplace English, built as a static site.

- **Chapters** follow *In the Workplace* (Bow Valley College), in book order.
- **Each lesson** has five parts: Words, Reading, Listening, Speaking, Grammar. XP per part; a lesson unlocks when the one before it is passed at 80%.
- **Words** come from the Cambridge B1 list in the user's own vocabulary file, ordered by how often they appear in the book, chapter by chapter.
- **Audio**: every word has a generated mp3 (word, then its example sentence). Listening parts are the book's own passages read aloud.

## Licences and credits

- Reading, vocabulary and listening texts: *In the Workplace*, Bow Valley College, licensed CC BY-SA 4.0. Adapted: passages are read aloud, and questions were written for them.
- Word list: Cambridge B1 Preliminary vocabulary list, filtered through the user's own Oxford/Cambridge spreadsheet. Definitions in Arabic are the user's own.
- Generated audio: synthesized speech, created for this project.

No commercial course media (audio or video) is hosted in this repository.

## Layout

    index.html          app shell, splash and sign-in gate
    assets/app.js       lessons, XP, gating, words, quiz, listening, speaking, grammar
    assets/auth.js      Supabase accounts, sync, admin dashboard
    data/words.js       Cambridge words with Arabic meanings, ordered by book frequency
    data/work.js        call-centre vocabulary
    data/func.js        function words
    data/lessons.js     20 lessons: book sections, speaking prompts, grammar index
    data/grammar.js     30 rules with exercises
    data/audio.js       word -> audio file manifest
    audio/w/            generated word audio
    audio/listen/       listening passages
    supabase/schema.sql schema, policies and the submissions table
