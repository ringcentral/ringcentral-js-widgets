export default function setup() {
  // Set the parent environment before workers start so Date uses UTC too.
  process.env.TZ = 'UTC';
}
