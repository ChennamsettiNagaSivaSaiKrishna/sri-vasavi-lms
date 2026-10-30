// Default DSA mid-term bank. Option 1 is the stored correct answer; each student paper shuffles questions and options.
module.exports = [
  ['What is the worst-case time complexity of searching in a balanced BST with n nodes?', 'O(log n)', 'O(n)', 'O(1)', 'O(n log n)'],
  ['Which data structure is used to implement recursion?', 'Stack', 'Queue', 'Heap', 'Hash table'],
  ['Amortised cost of push_back on a doubling dynamic array is:', 'O(1)', 'O(log n)', 'O(n)', 'O(n²)'],
  ['Which traversal of a BST yields keys in sorted order?', 'In-order', 'Pre-order', 'Post-order', 'Level-order'],
  ['A min-heap with n elements supports extract-min in:', 'O(log n)', 'O(1)', 'O(n)', 'O(√n)'],
  ['BFS on an unweighted graph finds:', 'Shortest paths by edge count', 'Minimum spanning tree', 'Topological order', 'Strongly connected components'],
  ["Dijkstra's algorithm fails when the graph has:", 'Negative edge weights', 'Cycles', 'Self loops', 'More than V² edges'],
  ['Maximum height difference between subtrees of any AVL node is:', '1', '0', '2', 'log n'],
  ['Open addressing with linear probing primarily suffers from:', 'Primary clustering', 'Stack overflow', 'Starvation', 'Thrashing'],
  ['A circular queue of capacity k using an array of size k+1 is full when:', '(rear + 1) mod (k+1) == front', 'rear == front', 'rear == k', 'front == 0'],
  ['DFS of a graph with V vertices and E edges (adjacency list) runs in:', 'O(V + E)', 'O(V·E)', 'O(V²)', 'O(E log V)'],
  ['Which structure gives O(1) average lookup by key?', 'Hash table', 'Sorted array', 'Linked list', 'Binary heap'],
  ['Postfix evaluation of "3 4 + 2 *" gives:', '14', '11', '10', '24'],
  ['The number of edges in a tree with n nodes is:', 'n − 1', 'n', 'n + 1', '2n'],
  ['Building a heap bottom-up from n elements takes:', 'O(n)', 'O(n log n)', 'O(log n)', 'O(n²)'],
];
