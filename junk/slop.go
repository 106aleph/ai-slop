// 不要な Go スクリプト。`go run junk/slop.go` で動きます。
package main

import (
	"fmt"
	"sync"
)

func main() {
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fmt.Println("スロップ")
		}()
	}
	wg.Wait()
	fmt.Println("10 個のスロップを並列で生成しました。")
}
