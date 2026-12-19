# Pitchside: live scores website

Shows real match results for football (all countries), basketball, hockey, baseball, American football, rugby, handball and volleyball. Tennis and cricket are not included because the data service used here does not offer them.

## What is in this folder

- `index.html` is the website people see.
- `api/scores.js` is a small server function. It fetches the scores, so your secret key never reaches visitors.
- `package.json` tells the host which Node version to use.

## Setup (about 20 minutes, on a computer)

1. **Get a data key.** Create a free account at https://dashboard.api-football.com. Copy your API key from the dashboard. The same key is used for every sport. If a sport shows a "not subscribed" message later, switch on its free plan in the dashboard.
2. **Put the files on GitHub.** Create a free account at https://github.com, make a new repository, and upload everything in this folder. Keep the `api` folder as it is.
3. **Publish with Vercel.** Create a free account at https://vercel.com using your GitHub login. Choose Add New, then Project, pick your repository, and open Environment Variables before deploying.
4. **Add your key.** Name: `SPORTS_API_KEY`. Value: the key from step 1. Then press Deploy.
5. Open the address Vercel gives you. Your site is live.

Optional: add an environment variable `CACHE_SECONDS` (default 60). It sets how long results are reused before asking the data service again. On the free plan (100 requests per day) use `900`.

## Good to know

- The free plan can limit which seasons you can read. If today's matches do not load and you see a message about your plan, a paid plan fixes it.
- Each sport has its own request allowance. Every visitor shares the cached result, so many visitors cost the same as one.
- Match timelines and team stats are shown for football only.
- Nothing here was tested against the live service, because no key was available when this was built. If something looks wrong on first load, the error message on the page names the cause. Send it to me and I will fix it.
