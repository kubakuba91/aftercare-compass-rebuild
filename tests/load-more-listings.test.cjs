const assert=require('node:assert/strict');const {test}=require('node:test');
const React=require('react');global.React=React;
const {renderToStaticMarkup}=require('react-dom/server');
const {AppRouterContext}=require('next/dist/shared/lib/app-router-context.shared-runtime');
const {LoadMoreListings}=require('../components/public/load-more-listings.tsx');
const router={replace(){throw Error('SSR must not navigate');}};
const render=props=>renderToStaticMarkup(React.createElement(AppRouterContext.Provider,{value:router},React.createElement(LoadMoreListings,{searchKey:"fixture",...props},React.createElement('article',null,'Distinct batch'))));
test('server HTML provides real previous/next anchors without JavaScript',()=>{
 const html=render({page:2,hasMore:true,loadedCount:50,totalCount:120,nextHref:'/search?page=3',previousHref:'/search'});
 assert(html.includes('href="/search?page=3"'));assert(html.includes('href="/search"'));assert(html.includes('Distinct batch'));assert(!html.includes('<button'));
});
test('last batch has no next link and retains its previous-page fallback',()=>{
 const html=render({page:3,hasMore:false,loadedCount:20,totalCount:120,nextHref:'/search?page=4',previousHref:'/search?page=2'});
 assert(html.includes('href="/search?page=2"'));assert(!html.includes('href="/search?page=4"'));assert(html.includes('End of results'));
});
