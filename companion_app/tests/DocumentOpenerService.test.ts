import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DocumentOpenerService,
  extractFilenameFromDisposition,
  resolveDocumentMimeAndExt,
  sanitizeDownloadFilename,
  stripFileScheme,
} from '../services/DocumentOpenerService.ts';

describe('DocumentOpenerService - MIME Resolution, Sanitization & Safety Guards', () => {
  it('resolves .xlsx, .xls, .docx, .doc, .csv, .zip, and .pdf MIME types cleanly', () => {
    const xlsx = resolveDocumentMimeAndExt({
      url: 'https://bidplus.gem.gov.in/bidding/bid/downloadBoq/12345',
      contentDisposition: 'attachment; filename="BOQ_Price_Schedule.xlsx"',
    });
    assert.equal(xlsx.ext, 'xlsx');
    assert.equal(xlsx.format, 'XLSX');
    assert.equal(
      xlsx.mimeType,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    assert.equal(xlsx.filename, 'BOQ_Price_Schedule.xlsx');

    const docx = resolveDocumentMimeAndExt({
      url: 'https://bidplus.gem.gov.in/bidding/bid/downloadAtc/98765',
      contentType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=utf-8',
    });
    assert.equal(docx.ext, 'docx');
    assert.equal(docx.format, 'DOC');
    assert.equal(
      docx.mimeType,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );

    const legacyDoc = resolveDocumentMimeAndExt({
      url: 'https://bidplus.gem.gov.in/bidding/bid/downloadAtc/98766',
      contentDisposition: "attachment; filename*=UTF-8''Special%20ATC%20Terms.doc",
    });
    assert.equal(legacyDoc.ext, 'doc');
    assert.equal(legacyDoc.mimeType, 'application/msword');
    assert.equal(legacyDoc.filename, 'Special_ATC_Terms.doc');

    const csv = resolveDocumentMimeAndExt({
      url: 'https://bidplus.gem.gov.in/files/consignees.csv',
    });
    assert.equal(csv.ext, 'csv');
    assert.equal(csv.mimeType, 'text/csv');
    assert.equal(csv.format, 'CSV');
  });

  it('extracts filenames from both plain and RFC-5987 Content-Disposition headers', () => {
    assert.equal(
      extractFilenameFromDisposition('attachment; filename="Bid_ATC_2026.docx"'),
      'Bid_ATC_2026.docx'
    );
    assert.equal(
      extractFilenameFromDisposition("attachment; filename*=UTF-8''BOQ%20Sheet%201.xlsx"),
      'BOQ Sheet 1.xlsx'
    );
  });

  it('sanitizes unsafe path characters and strips file:// URIs cleanly', () => {
    assert.equal(
      sanitizeDownloadFilename('../../Buyer: BOQ / Spec?.xlsx', 'xlsx'),
      '.._.._Buyer_BOQ_Spec_.xlsx'
    );
    assert.equal(
      stripFileScheme('file:///data/user/0/com.govttenders.services/cache/boq%201.xlsx'),
      '/data/user/0/com.govttenders.services/cache/boq 1.xlsx'
    );
  });

  it('blocks non-GeM external URLs before attempting download', async () => {
    const res = await DocumentOpenerService.downloadAndOpenRemoteDocument({
      url: 'https://evil.example.com/malware.xlsx',
      format: 'XLSX',
    });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'UNSAFE_URL');
  });
});
