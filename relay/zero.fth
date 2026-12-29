\ 0 を積んで、足して、降ろす
: relay ( -- ) pad 40 stdin read-line throw drop pad swap s>number? 2drop 0 + 0 .r cr ;
relay bye
