# Split Theory

Split Theory is an independent, interactive field guide to the information and economics of Wordle. Enter the clues yourself, inspect possible answers by feedback group, and compare what different opening guesses and solve deadlines reward. Nothing is submitted to the game. No account, API, or game-of-the-day data is needed.

## Run or publish

- Open `Split_Theory.html` for a single-file version that works offline. Generate it with `node scripts/build-standalone.mjs Split_Theory.html`.
- To develop or preview the source site, run `npm start` and open `http://localhost:8080`. Node runs the verification suite with `npm test`. The site has no package dependencies.
- For GitHub Pages, publish the repository's `main` branch at `/ (root)` in **Settings → Pages → Build and deployment → Deploy from a branch**. `index.html` and all site files use relative paths and require no build step.

## Data and assumptions

- `data/guesses.txt`: 14,855 unique accepted guesses from [Tab Atkins Jr.'s public snapshot](https://github.com/tabatkins/wordle-list/blob/main/words), Git blob `1f6037fd14c9a9700570dde7ac2a1a6f8e297dc2`. The [Wordle Tools dictionary check](https://wordletools.azurewebsites.net/CheckWordListsForChanges) reports the same total and no additions or removals. [Another independent solver](https://wordle.sqdsh.win/) reports the same total as of December 2026. This app bundles the snapshot and does not query a live dictionary.
- `data/answers.txt`: the optional 2,315-word historical answer set, mirrored by [Wordle Beyond the List](https://github.com/Atagoxx/wordle-beyond-the-list/tree/main/data), Git blob `4dd830e90fa96f29c2e95fb379bcde9678ea996c`. Its data notes trace the original list to the MIT-licensed `wordle-words` package. The snapshot may differ from the current editorial answer pool. Every word in the selected starting pool is given equal weight.
- The lab's Hard rule requires every guess to remain a possible answer. That is stricter than the NYT clue-reuse rule. Regular allows every accepted guess.
- The source notice distributed with the accepted-guess snapshot is in `data/GUESSES-LICENSE.txt`.

## What is computed

Feedback matches exact letters first and then misplaced letters left to right, consuming each answer letter at most once. A guess partitions the remaining words by the exact pattern. The expected drop in uncertainty is the weighted sum of `log2(N / group size)`, using the group size divided by `N` as its weight. Rankings include every legal guess. Expected remaining words, number of clue groups, and largest group are also shown or available in the CSV.

Utility equals the sum of the probability of a first correct guess on each turn times that turn's points. Failure by turn six earns zero. The first turn inherits the highest entered value. When at most two guesses matter, every nonwinning group gives one shot on the last turn, so the next-word score can be computed for all legal guesses from the split alone. With more turns, the utility rank uses a shortlist based on information, number of groups, and likelihood of an immediate solve. Each evaluated guess gets a solve-turn histogram from a deterministic follow-up policy that considers the feedback on each branch. Continuation choices are bounded for browser performance. Opening-plan searches keep up to eight promising Regular sequences at each length and compare adaptive starts in Hard. Those searches do not certify globally optimal multi-turn decision trees.

Wordle is a game of The New York Times. This project is an independent commentary and study tool.
