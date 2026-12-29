// One item of a data packet in full (signItems.js): its text or its bytes, and its other parts. For the page
// of an item that is signed (types/signData.js) and of one that is only read (types/readData.js).
import React from 'react';
import {ExactText, FactsCard, Heading, Notice} from './parts';
import {countOf} from './signItems';

// Above this, the bytes of a readable item are in pieces, not in one row.
const HEX_ROW_MAX = 4000;

export function ItemPage({item, bytesTitle, testID}) {
  const readable = item.text != null;
  const longHex = item.hex.length > HEX_ROW_MAX;
  return (
    <>
      {item.warning ? <Notice text={item.warning} testID={`${testID}-warning`} /> : null}
      {readable && item.text ? <ExactText text={item.text} testID={`${testID}-text`} /> : null}
      <FactsCard
        copy
        testID={`${testID}-item-facts`}
        rows={[
          ...item.extras,
          {label: 'Size', value: countOf(item.size, 'byte')},
          {label: 'SHA-256', value: item.sha256},
          readable && !longHex && item.hex ? {label: bytesTitle, value: item.hex} : null,
        ]}
      />
      {item.respaced ? <Notice text="Valu Wallet changed only the spaces and line breaks, so this is easy to read. The bytes on this page are exact." testID={`${testID}-json-note`} /> : null}
      {item.decoded ? (
        <>
          <Heading title="What the data holds" titleTestID={`${testID}-decoded-title`} />
          <ExactText text={item.decoded} testID={`${testID}-decoded`} />
        </>
      ) : null}
      {!readable || longHex ? (
        <>
          <Heading title={bytesTitle} titleTestID={`${testID}-bytes-title`} />
          <ExactText text={item.hex} mono testID={`${testID}-bytes`} />
        </>
      ) : null}
    </>
  );
}
