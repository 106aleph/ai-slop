;;; zero.el --- エディタに 0 を足してもらう  -*- lexical-binding: t; -*-
(princ (format "%d\n" (+ (string-to-number (read-from-minibuffer "")) 0)))
;;; zero.el ends here
