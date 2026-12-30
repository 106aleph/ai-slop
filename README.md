# ai-slop

コントリビューター欄をにぎわせるだけのリポジトリ。

[![Certified AI Slop Pro Max](https://narusenia.github.io/ai-slop-badge/badges/ai-slop-deluxe.svg)](https://narusenia.github.io/ai-slop-badge/)

![リポジトリ全体の行数の推移](https://raw.githubusercontent.com/106aleph/ai-slop/stats/lines.svg)

```mermaid
flowchart TB;
human(["人間「なんかやって」"]):::gold --> ai["AI がスロップを書く"]:::pink --> issue["Issue"] --> pr(["PR"]):::pink; ai -- "直して push" --> pr; human --> release(["リリースを公開"]):::gold; cron{{"時間が来る（cron）"}} -- "毎週" --> dependabot["Dependabot"]:::blue -- "更新の PR" --> pr;
subgraph CI["CI"]; ci0["checkout（履歴ごと）"] --> go["go-build"] & rust["rust-build"] & exc["excuses-build"] & pg["postgres を pull"]; subgraph build["docker build"]; go & rust & exc --> runtime["runtime"]; end; runtime & pg --> up["compose up"]; up --> save["イメージを docker save して<br/>コンテナの中のコンテナへ"]; up --> headlamp; subgraph docker["Docker コンテナ"]; headlamp["Headlamp"]; subgraph k8s["Kubernetes（k3s）"]; apply["kubectl apply"]:::blue --> j1["test"] & j2["tally"] & j3["slop-go"] & j4["slop-rust"] & j5["slop-py"] & j6["slop-sh"] & j7["slop-awk"] & j8["slop-sql"] & j9["slop-make"] & j10["slop-bf"] & j11["excuses"] & j12["iikanji"]; end; end; save --> apply; headlamp -. "のぞく" .-> apply; j1 & j2 & j3 & j4 & j5 & j6 & j7 & j8 & j9 & j10 & j11 & j12 --> wait["Complete か Failed が<br/>そろうまで 2 秒ごとに見る"]; wait -- "まだ" --> wait; wait --> logs["Job のログを全部出す"] --> ci9["クラスターごと消す"]; end;
subgraph always["毎回"]; subgraph compose["Compose"]; c1["compose.yaml を検査"] --> c2["部品を数える"] --> c3["「いい感じ」を管理"] --> c4["後片付け"]; end; subgraph lint["Lint"]; l1["Node"] --> l2["ShellCheck"] --> l3["Python"] --> l4["gofmt と vet"] --> l5["Django"] --> l6["help が出るか"]; end; subgraph policy["Policy"]; p1["README は薄いか"] --> p2["消えたアカウントが<br/>戻っていないか"] --> p3["ROSTER は本物か"]; end; subgraph codeql["CodeQL"]; q1["JavaScript"] & q2["Python"] & q3["Actions"] --> q4["たまに見つける"]; end; subgraph report["Slop Report"]; r1["集計を貼る"] --> r2["JSON を検査"]; end; end;
subgraph changed["関係するところを変えたときだけ"]; subgraph screens["Screens"]; s1["admin/open.sh"] --> s2["画面が開くか"] --> s3["Job が見えるか"] --> s4["Grafana で見えるか"] --> s5["見る以外は断るか"] --> s6["台帳は必要な行を断るか"] --> s7["全部閉じる"]; end; subgraph infra["Infra"]; i1["fmt、init、validate、test"] --> i2["tofu apply"] --> i3["PostgreSQL"] & i4["Kubernetes"] & i5["MicroVM"] --> i6["することがないのを確認"] --> i7["画面にする"] --> i8["全部消す"]; end; subgraph microvm["MicroVM"]; v1["VM を立てる"] --> v2["スロップを出す"] --> v3["電源を切る"]; end; subgraph relay["Relay"]; e1["35 言語を入れる"] --> e2["0 を運ぶ"] --> e3["大きい数も運ぶ"]; end; subgraph images["Images"]; m1["イメージを集める"] --> m2["消えていないか"]; m2 -- "3 回まで" --> m2; end; end;
subgraph package["Package"]; k1["junk を build"] --> k2["3 回目のスロップが出るか"] --> k3{"PR ではない？"} -- "はい" --> k4["ghcr.io へ push"]:::gold; end; subgraph lines["Lines"]; n1["全コミットの行数を数える"] --> n2{"main が進んだ？"} -- "いいえ" --> n3["stats ブランチを上書き"]:::blue; end;
pr ==> ci0 & c1 & l1 & p1 & q1 & q2 & q3 & r1; pr -.-> s1 & i1 & v1 & e1 & m1 & k1; release ==> k1; cron -- "毎日" --> r1; cron -- "毎週" --> q1 & q2 & q3 & m1; s1 & i4 -. "k8s/run.sh" .-> ci0; i5 -.-> v1;
ci9 & c4 & l6 & p3 & q4 & r2 ==> green{"全部成功？"}:::gold; s7 & i8 & v3 & e3 & m2 -.-> green; k3 -. "PR だった" .-> green; green -- "落ちた" --> ai; green -- "はい" --> merge(["人間「マージして」"]):::gold ==> main(["main へ push"]):::blue; main ==> ci0 & c1 & l1 & p1 & q1 & q2 & q3 & r1 & n1; main -.-> s1 & i1 & v1 & e1; n2 -- "はい" --> later["次の実行に任せる"] -.-> n1; n3 --> readme["README のグラフが伸びる"]:::blue -- "満足して、また言う" --> human;
classDef default fill:#1d1240,stroke:#a855f7,color:#ffffff,stroke-width:1.5px; classDef gold fill:#4a2a3a,stroke:#fde68a,color:#ffffff,stroke-width:1.5px; classDef pink fill:#4a1a3f,stroke:#f472b6,color:#ffffff,stroke-width:1.5px; classDef blue fill:#123a55,stroke:#38bdf8,color:#ffffff,stroke-width:1.5px;
```
