# 統計的に有意な差が出ないように 0 を足す
n <- as.numeric(readLines(file("stdin"), n = 1))
cat(format(n + 0, scientific = FALSE), "\n", sep = "")
