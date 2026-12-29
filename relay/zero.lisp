;;; 0 を足すマクロを書きたい気持ちを抑える
(defun plus-zero (n)
  (+ n 0))

(format t "~d~%" (plus-zero (read)))
