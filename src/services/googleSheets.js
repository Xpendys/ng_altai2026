async function getPurchasesStats({ email, phone, marketplaces }) {
  const sheetId = process.env.GOOGLE_SHEETS_ID;
  const apiKey = process.env.GOOGLE_SHEETS_API_KEY;

  if (!sheetId || !apiKey) {
    return {
      warning: 'Google Sheets не подключен. Заполните GOOGLE_SHEETS_ID и GOOGLE_SHEETS_API_KEY.',
      rows: []
    };
  }

  const range = encodeURIComponent('Sheet1!A1:Z1000');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?key=${apiKey}`;
  const response = await fetch(url);

  if (!response.ok) {
    return {
      warning: `Не удалось получить данные из Google Sheets: ${response.status}`,
      rows: []
    };
  }

  const data = await response.json();
  const [header = [], ...records] = data.values || [];

  const rows = records
    .map((row) => Object.fromEntries(header.map((column, index) => [column, row[index] || ''])))
    .filter((row) => {
      const marketplace = (row.marketplace || '').toLowerCase();
      const allowed = new Set(marketplaces.map((m) => m.toLowerCase()));
      const byMarketplace = allowed.size === 0 || allowed.has(marketplace);
      const byIdentity = row.email === email || row.phone === phone;
      return byMarketplace && byIdentity;
    });

  return { warning: null, rows };
}

module.exports = { getPurchasesStats };
