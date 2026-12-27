/** What stands beside a total some of whose goods have no price: "1 ürünün fiyatı yok". */
const unpricedText = (count: number): string =>
  `${count.toLocaleString("tr-TR")} ürünün fiyatı yok`;

export { unpricedText };
