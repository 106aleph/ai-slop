<script setup lang="ts">
defineProps<{ color: string; name: string }>();
</script>

<template>
  <svg viewBox="0 0 60 104" aria-hidden="true">
    <path d="M10 8h40l4 9v72l-4 9H10l-4-9V17z" fill="#c8ccd2" />
    <path d="M6 18h48v70H6z" :fill="color" />
    <path d="M6 18h9v70H6z" fill="#fff" opacity=".28" />
    <circle cx="30" cy="52" r="19" fill="#fff" />
    <text x="30" y="52" text-anchor="middle" dominant-baseline="central" font-size="22" font-weight="800" :fill="color">{{ [...name][0] }}</text>
  </svg>
</template>
