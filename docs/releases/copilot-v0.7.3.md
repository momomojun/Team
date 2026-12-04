# Copilot v0.7.3（2026-12-02）

只修问题的一版。

## 修了什么

- **“第二天轻松一点”只改第二天**：原来 Intake 只看见“轻松”，把整趟的节奏改成轻松，回复“好，改了：节奏改成轻松”，每一天都少了（12-01 用网站连线上 Copilot 测底部输入条时发现的，这句还是对话框里推荐的例句）。现在说了某一天、又是想让它轻松些的（“第二天轻松一点”“第2天别排太满”“第三天太赶了”“最后一天少去几个地方”“make day 3 easier”“the second day feels too packed”），按上一次排出来的那天有几站，让那天最多少一站（至少留一站），整趟节奏不动；回复写“好，第 2 天少排一些：原来 5 个地方，现在最多 4 个，别的天和整趟的节奏不变”。说的是休息一天（“第二天休息”）的照旧归规划 agent。之后改别的也一直记着，换新行程清掉。
- **“Going-to-the-Sun Road”里的 Sun 不再当成星期天**（12-03 在网页里试新的英文例句时发现）：原来问“when does Going-to-the-Sun Road usually open”会回“I'll plan from December 6, 2026 (Sun)”，还拿那一天去答通不通车。现在星期几的缩写（Sun、Sat、Wed……）要前面有 next / this / on 才算，连字符连着的也不算；写全的（Sunday、Friday）照旧。

## 怎么试

先说“6月从弗雷斯诺去优胜美地玩4天，节奏适中”，排好以后说“第二天轻松一点”：只有第 2 天少一站，节奏还是适中。

## 怎么用、回滚

```bash
COPILOT_TAG=copilot-v0.7.3 docker compose -f copilot/docker-compose.yml up -d
```

回滚到上一版：`COPILOT_TAG=copilot-v0.7.2`；Modal 上在 Actions 里手动跑 “Deploy Copilot to Modal”，tag 填 `copilot-v0.7.2`。

---

# Copilot v0.7.3 (2026-12-02)

A bug-fix release.

## Fixes

- **"Make day 2 easier" now changes only day 2**: Intake used to see only the word "easier" and switch the whole trip to a relaxed pace, replying "changed the pace to relaxed", so every day lost stops (found on Dec 1 while testing the new bottom bar against the production Copilot; it is even one of the suggested follow-ups in the chat). Now, when a message names one day and asks for it to be lighter ("第二天轻松一点", "第2天别排太满", "第三天太赶了", "最后一天少去几个地方", "make day 3 easier", "the second day feels too packed"), that day gets at most one stop fewer than in the last plan (keeping at least one), and the overall pace stays the same. The reply says "Sure, day 2 is lighter now: it had 5 stops, now at most 4. The other days and the overall pace stay the same." Asking for a day off ("第二天休息") is still handled by the planning agent. The cap is kept through later changes and cleared when a new trip starts.
- **"Sun" in "Going-to-the-Sun Road" is no longer read as Sunday** (found on Dec 3 while trying the new English examples on the web page): asking "when does Going-to-the-Sun Road usually open" used to reply "I'll plan from December 6, 2026 (Sun)" and answer for that date. Weekday abbreviations (Sun, Sat, Wed…) now count only after next / this / on, and never when joined by a hyphen; full names (Sunday, Friday) work as before.

## How to try it

Say "6月从弗雷斯诺去优胜美地玩4天，节奏适中" (Yosemite for 4 days in June from Fresno, balanced pace); once it's planned, say "第二天轻松一点" (make day 2 easier): only day 2 loses a stop, and the pace stays balanced.

## Use and rollback

```bash
COPILOT_TAG=copilot-v0.7.3 docker compose -f copilot/docker-compose.yml up -d
```

To roll back: `COPILOT_TAG=copilot-v0.7.2`; on Modal, run "Deploy Copilot to Modal" manually in Actions with the tag `copilot-v0.7.2`.
