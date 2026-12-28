import mark from "./swarm.svg";

export function SwarmMark() {
  return <img className="swarmMark" src={mark} alt="" />;
}

export function Brand({ home }: { home: () => void }) {
  return (
    <button className="brand" aria-label="SWARM" onClick={home}>
      <SwarmMark />
      <svg
        className="wordmark"
        aria-hidden="true"
        viewBox="0 0 134 20"
        fill="currentColor"
        fillRule="evenodd"
      >
        <path d="M20 0L18 4H5V8H17L20 11V17L17 20H0L2 16H15V12H3L0 9V3L3 0Z" />
        <path d="M24 0H29L33 13L37 3H40L44 13L48 0H53L46.5 20H42L38.5 11L35 20H30.5Z" />
        <path d="M54 20L64 0H69L79 20H73.5L66.5 5.5L59.5 20Z" />
        <path d="M83 0H100L104 4V10L100 14H99L105 20H98L92.5 14H88V20H83ZM88 4V10H97.5L99 8.5V5.5L97.5 4Z" />
        <path d="M109 20V0H114L121.5 10L129 0H134V20H129V8L121.5 18L114 8V20Z" />
      </svg>
    </button>
  );
}
