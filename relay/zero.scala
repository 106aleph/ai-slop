// Java で足した 0 を、同じ JVM でもう一度足す
object Zero extends App {
  println(scala.io.StdIn.readLine().trim.toLong + 0)
}
