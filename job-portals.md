# Job Portals & Company Career Pages

Organized by region for daily job discovery automation. Direct ATS boards are scraped via public APIs.

---

## 🌎 North America — ATS Boards

### Greenhouse API
- https://job-boards.greenhouse.io/capco
- https://job-boards.greenhouse.io/torq
- https://job-boards.greenhouse.io/huntress
- https://job-boards.greenhouse.io/defenseunicorns
- https://job-boards.greenhouse.io/jetzero
- https://job-boards.greenhouse.io/skildai-careers
- https://job-boards.greenhouse.io/standardnuclearinc
- https://job-boards.greenhouse.io/postman

### Lever API
- https://jobs.lever.co/zanskar

---

## 🌍 EMEA — ATS Boards

(Add EMEA direct ATS company boards as discovered)

---

## 🌏 APJ — ATS Boards

### Greenhouse API
- https://job-boards.greenhouse.io/postman

### Lever API
- https://jobs.lever.co/saronic

### Workable
- https://apply.workable.com/fundingsocieties/
- https://apply.workable.com/intellecthq/
- https://apply.workable.com/lingoace/

---

## Remote Job Aggregators (Automatic Tracks)

**Note:** These are fetched automatically and do not require entries in this file.

- RemoteOK: https://remoteok.io/ (10K+ remote jobs, global)
- We Work Remotely: https://weworkremotely.com/ (5K+ remote jobs, global)

---

## Status Summary

### Working ATS Boards
- **Greenhouse:** capco (733 jobs), torq, postman, huntress, defenseunicorns, jetzero, standardnuclearinc
- **Lever:** saronic
- **Workable:** Funding Societies, Intellect, LingoAce (Singapore)
- **RemoteOK:** 10K+ jobs (working)
- **We Work Remotely:** Needs scraper fix (currently returning 0)

### Non-Working / Deprecated
- **Ashby:** Public API now returns 401 (authentication required)
- **Lever (deprecated):** zanskar, whatfix, druva, waabi, pennylane (404 errors)

---

## How to Add More Boards

### For Greenhouse
```
- https://job-boards.greenhouse.io/{company-slug}
```

### For Lever
```
- https://jobs.lever.co/{company-slug}
```

### For Ashby (if still public)
```
- https://jobs.ashbyhq.com/{company-slug}
```

### For Workable
```
- https://apply.workable.com/{company-slug}/
```

---

## Source References
- Career Ops: https://github.com/santifer/career-ops
- Brian's Job Search: https://briansjobsearch.com/
