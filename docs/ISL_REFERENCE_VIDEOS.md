# ISL reference video integration

The Vocabulary details panel now provides:
- Official ISLRTC self-learning course video embeds for the greeting and manners topics.
- A word-specific search link into the official ISLRTC dictionary for every vocabulary entry.
- A clear note that a learning/reference video is not itself a labelled training sample.

## Sources

- ISLRTC Module 1.1, *Manners and etiquettes*: https://www.youtube.com/watch?v=n42ohSmbAFI
- ISLRTC Module 1.2, *Greeting and salutations in Indian Sign Language*: https://www.youtube.com/watch?v=5vHmvYA8Z6Q
- Official ISLRTC dictionary word search: https://divyangjan.depwd.gov.in/islrtc/search.php?search=

The videos are embedded from YouTube using its privacy-enhanced `youtube-nocookie.com` host. The project does not download, re-host, or claim ownership of those videos. A word-level dictionary result must still be checked before marking a sign verified. The topic-level course modules are supporting learning references, not proof that every word in the group appears in that lesson.

## Recognition dataset distinction

Watching a reference video does not add training examples. To train dynamic recognition, collect consented signer recordings, label each sign and session, extract ordered landmark sequences, and evaluate on held-out signers/sessions. Do not scrape or repurpose the embedded teaching videos as training data without permission and suitable rights.
