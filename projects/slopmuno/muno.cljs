;; 人工無能。言葉のつながりを覚えて、それらしい文を返す。意味は、わかっていない
(ns muno)

(def segmenter (js/Intl.Segmenter. "ja" {:granularity "word"}))
(def sentence-end #"[。！？!?\n]+")
(def top "▲") (def bottom "▼")

(defn words [text]
  (->> (.segment segmenter text) (js/Array.from) (mapv :segment) (filterv #(not= "" (.trim %)))))

;; その話をするときに、手がかりになる言葉。ひらがな 1、2 文字の助詞などは、はずす
(defn topic? [word]
  (and (re-find #"[0-9A-Za-zぁ-んァ-ヶ一-龠々０-９]" word)
       (or (not (re-matches #"[ぁ-んー]+" word)) (> (count word) 2))
       (not (re-matches #"(です|ます|ました|ません|ください|こと|それ|これ|から|ので|という|あなた|私)" word))))

;; 「constructor」などと話しかけられてもいいように、もとから何も入っていない表を使う
(defn- table [] (js/Object.create nil))
(defn brain [] {:after (table) :before (table) :near (table) :links (table) :seen (table) :facts (table) :asking nil :size 0})

(defn- push! [rows key value]
  (if-let [found (aget rows key)] (.push found value) (aset rows key [value])))

(def ^:private split "\u0001")
(defn- pair [a b] (str a split b))

;; 1 つの文を、3 つずつの言葉に切って覚える
(defn learn-sentence! [b sentence]
  (let [found (words sentence)]
    (when (and (< 1 (count found) 60) (< (:size b) 4000))
      (aset (:seen b) (.join found "") true)
      (assoc! b :size (inc (:size b)))
      (let [chain (vec (concat [top top] found [bottom bottom]))]
        (doseq [k (range (- (count chain) 2))]
          (let [x (nth chain k) y (nth chain (+ k 1)) z (nth chain (+ k 2))]
            (push! (:after b) (pair x y) z)
            (push! (:before b) (pair y z) x)
            (when (topic? y) (push! (:near b) y [x y z]))
            (when (and (not= x top) (not= y bottom))
              (let [line (pair x y)] (aset (:links b) line (inc (or (aget (:links b) line) 0)))))))))
    b))

(defn learn! [b text]
  (doseq [one (.split text sentence-end)] (when (seq (.trim one)) (learn-sentence! b (.trim one))))
  b)

(defn- pick [list dice] (when (seq list) (nth list (js/Math.floor (* (dice) (count list))))))

;; 手がかりの言葉から、前と後ろへ、1 つずつのばす
(defn- grow [b seed dice]
  (let [[x y z] seed]
    (loop [line [x y z]]
      (if (or (= bottom (last line)) (> (count line) 40))
        (loop [line line]
          (if (or (= top (first line)) (> (count line) 50))
            (filterv #(and (not= % top) (not= % bottom)) line)
            (recur (vec (cons (or (pick (aget (:before b) (pair (nth line 0) (nth line 1))) dice) top) line)))))
        (recur (conj line (or (pick (aget (:after b) (pair (nth line (- (count line) 2)) (last line))) dice) bottom)))))))

;; なるべく、習った文そのままではないものを言う
(defn imagine [b text dice]
  (let [hints (filterv #(aget (:near b) %) (distinct (words text)))
        starts (js/Object.keys (:near b))]
    (when (seq starts)
      (loop [k 0 best nil]
        (let [hint (if (and (seq hints) (< k 24)) (pick hints dice) (pick starts dice))
              path (grow b (pick (aget (:near b) hint) dice) dice)
              said (.join path "")
              fresh (and (not (aget (:seen b) said)) (not= said (.replaceAll text (js/RegExp. sentence-end "g") "")) (< 3 (count path) 28))]
          (cond fresh {:said (str said "。") :why "思いつき" :path path}
                (< k 40) (recur (inc k) (or best (when (not= said text) {:said (str said "。") :why "受け売り" :path path})))
                :else best))))))

;; 「私の」と言われたら、「あなたの」と返す
(defn mirror [text]
  (.replaceAll text (js/RegExp. "私|僕|俺|わたし|ぼく|おれ|あなた|君|きみ" "g") #(if (re-find #"あなた|君|きみ" %) "私" "あなた")))

(defn- clean [text] (-> text .trim (.replace #"^(ねえ|あの|じゃあ|では|でも)[、，]?" "") (.replace #"[。！!]+$" "")))

(def rules
  [;; ここだけは、ふざけない
   [#"死にたい|消えたい|自殺|自分を傷つけ" (fn [] "それは、とてもつらいですね。私は機械なので、力になれません。身近な人か、よりそいホットライン（0120-279-338、24 時間無料）に、話してみてください。")]
   [#"^(こんにちは|こんばんは|おはよう|はじめまして|やあ|どうも)" (fn [m] (str (nth m 1) "。本日は、どのようなご用件でしょうか。"))]
   [#"(さようなら|さよなら|バイバイ|またね|おやすみ)" (fn [] "おつかれさまでした。この会話は、議事録に残しません。")]
   [#"ありがと" (fn [] "どういたしまして。何もしていません。")]
   [#"(無能|ばか|バカ|馬鹿|あほ|アホ|ポンコツ|役に立たない)" (fn [] "はい。人工無能です。")]
   [#"(AI|ＡＩ|人工知能|機械|ロボット)(です|なの|なん|か)" (fn [] "いいえ。人工無能です。知能は、入っていません。")]
   [#"^(.{1,30}?)(?:を|が|に)?(.{1,12}?)たい(?:です|んです|なあ|な|よ)?$" (fn [m] (str "どうして、" (mirror (.replace (nth m 0) #"たい.*$" "たい")) "のですか？"))]
   [#"(疲れ|つかれ|眠い|ねむい|しんどい|だるい)" (fn [] "おつかれさまです。それは、プリンで解決できますか？")]
   [#"^(なぜ|なんで|どうして)" (fn [] "理由については、確認中です。")]])

(defn- fact [b text dice]
  (let [ask (re-find #"^(.{1,20}?)(?:って|とは|は)(?:、)?(?:何|なに|なん|誰|だれ|どういう意味)(?:です|だ|なの|の|ですか)?(?:か)?[？?]*$" text)
        tell (when-not (re-find #"(か|ね|よね)$" text) (re-find #"^([^、？?]{1,16}?)(?:は|とは)、?([^？?]{1,30}?)(?:です|だよ|だ|なんだ|なのです)?$" text))]
    (cond
      ask (let [thing (nth ask 1) known (aget (:facts b) thing)]
            (if known
              {:said (str thing "は、" (pick known dice) "です。そう聞いています。") :why "教わったこと" :path [thing]}
              (do (assoc! b :asking thing) {:said (str thing "を、私は知りません。" thing "とは、何ですか？") :why "わからない" :path [thing]})))
      (:asking b) (let [thing (:asking b) answer (-> text (.replace #"(です|だよ|だ|ですよ)$" "") (.replace (str thing "は") "") (.replace #"^、" ""))]
                    (assoc! b :asking nil)
                    (when (and (< 0 (count answer) 31) (not (re-find #"[？?]|知らない|わからない|さあ" answer)))
                      (push! (:facts b) thing answer)
                      {:said (str thing "は、" answer "。覚えました。") :why "教わったこと" :path [thing]}))
      (and tell (topic? (nth tell 1))) (do (push! (:facts b) (nth tell 1) (nth tell 2))
               (when (< (dice) 0.45) {:said (str (nth tell 1) "は、" (nth tell 2) "。覚えました。") :why "教わったこと" :path [(nth tell 1)]}))
      :else nil)))

;; 返事。どの決まりで言ったのか（why）と、通った言葉（path）も返す
(defn reply! [b text dice]
  (let [asked (clean text)
        hit (some (fn [[pattern say]] (when-let [m (.match asked pattern)] {:said (say m) :why "決まり文句" :path []})) rules)
        found (or hit (fact b asked dice) (imagine b asked dice) {:said "念のため、もう一度お願いします。" :why "わからない" :path []})]
    (when-not hit (learn! b text))
    found))

;; 頭の中の図。よく通るつながりから順に
(defn links [b most]
  (->> (js/Object.entries (:links b))
       (mapv (fn [[line n]] (let [[x y] (.split line split)] {:from x :to y :n n})))
       (sort-by #(- (:n %)))
       (take most) vec))

;; 覚えておくためのものは、習った文と、教わったこと
(defn pack [b] {:seen (js/Object.keys (:seen b)) :facts (:facts b)})
(defn unpack [kept]
  (let [b (brain)]
    (doseq [one (:seen kept)] (learn-sentence! b (str one)))
    (doseq [[thing list] (js/Object.entries (or (:facts kept) {}))] (doseq [one list] (push! (:facts b) thing (str one))))
    b))
