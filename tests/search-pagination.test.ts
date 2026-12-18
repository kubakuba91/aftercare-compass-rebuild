import assert from "node:assert/strict";
import { test } from "node:test";
import { searchMetadata } from "../lib/search-metadata";
import { searchPage, searchPageHref, searchPagesKey, mergePageBatches } from "../lib/search-pagination";
test("pagination preserves search filters and generates crawlable distinct URLs",()=>{
 const query={q:"Philadelphia, PA",population:["Women","Co-ed"],page:"1",selected:"private-ui-selection",filters:"1"};
 const url=searchPageHref(query,2);const parsed=new URL(url,"https://www.aftercarecompass.com");
 assert.equal(parsed.searchParams.get("page"),"2");assert.equal(parsed.searchParams.get("q"),query.q);assert.deepEqual(parsed.searchParams.getAll("population"),["Co-ed","Women"]);assert(!parsed.searchParams.has("selected"));assert(!parsed.searchParams.has("filters"));
 assert.equal(searchPagesKey(query),searchPagesKey({...query,page:"4",selected:"another"}));assert.notEqual(searchPagesKey(query),searchPagesKey({...query,q:"Reading, PA"}));
 for(const value of ["0","-1","Infinity","1e99","2.4","9999999999999"])assert.equal(searchPage(value),1);
 assert.equal(searchPage("2"),2);
});
test("browse pages have self canonical URLs; filtered and alternate-sort pages are noindex, follow",()=>{
 const home=searchMetadata({});const second=searchMetadata({page:"2"});
 assert.equal(home.alternates?.canonical,"https://www.aftercarecompass.com/search");assert.equal(second.alternates?.canonical,"https://www.aftercarecompass.com/search?page=2");
 assert.deepEqual(second.robots,{index:true,follow:true});
 assert.equal(searchMetadata({type:"continued_care",page:"2"}).alternates?.canonical,"https://www.aftercarecompass.com/search?type=continued_care&page=2");
 assert.equal(searchMetadata({type:"sober_living",sort:"recommended",page:"1",selected:"x"}).alternates?.canonical,home.alternates?.canonical);
 for(const query of [{q:"Reading, PA"},{sort:"name-asc"},{population:"Women"},{maxPrice:"200"}])assert.deepEqual(searchMetadata(query).robots,{index:false,follow:true});
});
test("infinite scrolling retains prior batches but direct, backward, or filter navigation resets correctly",()=>{
 let batches=[{page:1,data:["a","b"]}];
 batches=mergePageBatches(batches,{page:2,data:["c","d"]});assert.deepEqual(batches.flatMap(b=>b.data),["a","b","c","d"]);
 batches=mergePageBatches(batches,{page:2,data:["c","e"]});assert.equal(batches.length,2);assert.deepEqual(batches[1].data,["c","e"]);
 assert.deepEqual(mergePageBatches(batches,{page:1,data:["a","b"]}),[{page:1,data:["a","b"]}]);
 assert.deepEqual(mergePageBatches(batches,{page:7,data:["z"]}),[{page:7,data:["z"]}]);
});
