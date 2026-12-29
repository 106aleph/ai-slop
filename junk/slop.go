// 不要な Go スクリプト。`go run junk/slop.go -n 5 -workers 2` で動きます。
package main

import (
	"flag"
	"fmt"
	"sync"
)

type job struct {
	index int
	word  string
}

func worker(id int, jobs <-chan job, results chan<- string, wg *sync.WaitGroup) {
	defer wg.Done()
	for j := range jobs {
		results <- fmt.Sprintf("[worker %d] %d: %s", id, j.index, j.word)
	}
}

func main() {
	n := flag.Int("n", 3, "生成するスロップの数")
	workers := flag.Int("workers", 2, "並列 worker の数")
	word := flag.String("word", "スロップ", "生成する文字列")
	flag.Parse()

	if *n < 0 {
		*n = 0
	}
	if *workers < 1 {
		*workers = 1
	}
	if *n > 0 && *workers > *n {
		*workers = *n
	}

	jobs := make(chan job, *n)
	results := make(chan string, *n)
	var wg sync.WaitGroup
	for id := 1; id <= *workers; id++ {
		wg.Add(1)
		go worker(id, jobs, results, &wg)
	}
	for i := 1; i <= *n; i++ {
		jobs <- job{index: i, word: *word}
	}
	close(jobs)
	wg.Wait()
	close(results)

	count := 0
	for line := range results {
		fmt.Println(line)
		count++
	}
	fmt.Printf("%d 個の%sを %d 並列で生成しました。\n", count, *word, *workers)
}
