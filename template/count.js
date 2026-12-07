// Shared by the site and the video: the text a number shows `p` of the way
// (0 to 1) through counting up to `final`. Anything that isn't a plain
// number ("Q4", "v7", "10pm") is left alone.
(() => {
  const NUMBER =
    /^([$€£]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%|×|x|s|ms|k|K|m|M|\+)?$/;

  window.yirCountText = (final, p) => {
    const match = NUMBER.exec(final);
    if (!match || p >= 1) return final;
    const [, prefix, whole, fraction = '', suffix = ''] = match;
    const places = fraction ? fraction.length - 1 : 0;
    const target = Number(whole.replace(/,/g, '') + fraction);
    const value = (target * Math.max(0, p)).toFixed(places);
    const [int, dec] = value.split('.');
    const grouped = whole.includes(',')
      ? Number(int).toLocaleString('en-US')
      : int;
    return `${prefix}${grouped}${dec ? `.${dec}` : ''}${suffix}`;
  };
})();
