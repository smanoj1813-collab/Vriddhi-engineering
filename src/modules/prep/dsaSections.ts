// src/modules/prep/dsaSections.ts
//
// DSA theory for the four placement-relevant languages. Every module is a
// full theory section (a shared, language-agnostic explanation) plus a short
// per-language implementation note. Modules are organised the same way the
// placement outline is: 15 modules, grouped per the spreadsheet structure.
//
// Theory content is hand-written, language-agnostic and reference-grade: no
// fabricated answer keys, no invented questions. Java/Python tracks omit the
// C/C++-only modules (pointers, storage classes) — the sheet itself labels
// that section "Not relevant for Java/Python".

export type DslLanguage = 'c' | 'cpp' | 'java' | 'python';

export const DSA_LANGUAGES: { id: DslLanguage; label: string; sub: string }[] = [
  { id: 'c', label: 'C', sub: 'C — pointers, arrays, bit math' },
  { id: 'cpp', label: 'C++', sub: 'C++ — STL, RAII, templates' },
  { id: 'java', label: 'Java', sub: 'Java — OOP, collections, generics' },
  { id: 'python', label: 'Python', sub: 'Python — dynamic, built-in collections' },
];

export interface DslModule {
  id: string;
  monogram: string;
  title: string;
  blurb: string;
  /** Sheet topic list — each topic carries its own short explanation. */
  topics: { title: string; explanation: string }[];
  /** Shared theory — markdown, rendered with PrepMarkdown. */
  body: string;
  /** Per-language implementation note (plain text, rendered inside the expanded card). */
  notes: Record<DslLanguage, string>;
  /** Languages this module is relevant in. Hidden from the others. */
  languages: DslLanguage[];
}

export const DSA_MODULES: DslModule[] = [
  {
    id: 'pointers-storage',
    monogram: 'SP',
    title: "Storage classes & pointers",
    blurb: "Storage classes, pointers, pass-by-value/address/pointer — the C/C++-only foundation.",
    topics: [
      { title: "Storage Classes", explanation: `Storage class controls a variable’s duration and visibility. auto lives in the block; static survives across calls and (at file scope) stays private to the file; extern declares a variable defined elsewhere; register was a hint to keep the value in a CPU register (the compiler may ignore it).` },
      { title: "Pointers", explanation: `A pointer stores a memory address, not a value. Declare as type *name; assign with &variable; dereference with *pointer; take an address with &. Every array address in C/C++ is a pointer.` },
      { title: "Pass by value using pointers", explanation: `Passing a pointer by value copies the pointer itself — the callee can read the pointed-to data and modify it, but cannot reassign what the pointer points at.` },
      { title: "Pass by reference using pointers", explanation: `Passing by reference (in C++ an alias like int &) or by pointer passes the address through, so the callee can modify the caller’s variable. In C this is the only way to get call-by-reference behaviour.` },
      { title: "Double pointers", explanation: `A pointer to a pointer (int **p) holds the address of a pointer variable. It lets a function modify or reassign the pointer itself — the canonical way to return an allocated array from a function.` },
      { title: "How pointers are used in DSA", explanation: `Every linked list, tree and hash-table node is addressed by pointers; every array in C/C++ is addressed by pointer arithmetic (*(a + i)); graphs and heaps are built from nodes that chain through pointers.` },
    ],
    languages: ['c', 'cpp'],
    body: `# Storage classes & pointers

**What this covers.** The storage duration and scope rules that govern every variable in C and C++, and pointers — memory-address variables that make these languages the way they are. This is the Pre-DSA layer: arrays, strings and memory management are all pointers in disguise.

**Storage classes.**
- \`auto\` — automatic storage, scoped to the block; default for local variables.
- \`static\` — retains its value across calls; file-scope statics are visible only in their translation unit.
- \`extern\` — declares a variable defined in another translation unit.
- \`register\` — a *suggestion* to hold the variable in a CPU register; the compiler may ignore it.

**Pointers.** A pointer variable holds a memory address, not a value. \`int *p\` points at an \`int\`; \`p\` holds the address of that \`int\`. You dereference with \`*p\` (read or write the value) and take the address with \`&p\`. Because every variable lives at an address, arrays are essentially pointers: \`arr\` is \`&arr[0]\`, and \`arr[i]\` is \`*(arr + i)\`.

**Pass by value, by address and by pointer.**
- By value copies the value — the callee cannot change the caller's variable.
- By address/pointer passes the address — the callee can modify the caller's variable through the pointer.
- \`pass by reference\` in C++ (\`int &r\`) is an alias, not a copy — the same as an address variable with a nicer syntax.

**Double pointers** hold the address of a pointer variable (\`int **pp\`), letting a function return or modify the pointer itself — the canonical way to grow an array inside a function.

**How pointers are used in DSA.** Every linked structure (list nodes, tree nodes, hash table links) chains via pointers. Every array in C/C++ is addressed by pointer arithmetic, which is why \`*(a + i)\` and \`a[i]\` are interchangeable.`,
    notes: {
      c: 'C: a pointer is \`type *name\`; assign with \`&variable\`; dereference with \`*pointer\`; \`NULL\` marks a missing pointer. Memory is managed with \`malloc\`/\`free\` (or \`calloc\`/\`realloc\`) and every \`malloc\` must be \`free\`d.',
      cpp: 'C++: same syntax, but use \`std::unique_ptr\` / \`std::shared_ptr\` for owned heap memory instead of raw \`malloc\`/\`free\`. \`auto pointer\` and range-based \`for\` loops reduce the need to write pointer arithmetic by hand.',
      java: 'Not applicable — Java has no pointer types. Objects are referenced by their runtime identity, and there is no \`&var\` or \`*p\`.',
      python: 'Not applicable — Python has no pointer variables. Every name is a reference to an object; \`is\` checks identity, \`==\` checks equality.',
    },
  },
  {
    id: 'arrays-strings',
    monogram: 'AS',
    title: "Arrays & strings",
    blurb: "Arrays introduced, memory management, 2D/3D/n-D, strings — the shared foundation.",
    topics: [
      { title: "Arrays Introduction", explanation: `A fixed-size contiguous block of memory holding values of one type. Indexing gives O(1) access; the size is baked into the type.` },
      { title: "Memory Management in Arrays", explanation: `Stack arrays (int arr[n]) live in the stack frame and are bounded by size; heap arrays are sized at runtime via malloc/calloc/realloc/free.` },
      { title: "2D Arrays", explanation: `Arrays of rows — a matrix. Accessed by arr[i][j]; used for grids, tables and images. Each row is itself an array.` },
      { title: "3D Arrays", explanation: `Arrays of 2D arrays — a cube of slices. Accessed by arr[k][i][j]; useful for multi-layered data.` },
      { title: "n-dimensional Arrays", explanation: `The same pattern extended to k indices — a k-dimensional grid. Memory grows as n1 x n2 x ... x nk.` },
      { title: "Arrays Advantages", explanation: `O(1) random access, contiguous memory (good cache locality), and simple reasoning about bounds — predictable cost per access.` },
      { title: "Strings", explanation: `A string is a sequence of characters. In C/C++ it is a char array terminated by a NUL byte; Java and Python strings are first-class immutable objects.` },
      { title: "Concept of ASCII in Strings", explanation: `ASCII maps each character to a number 0-127; the same value is stored in a char everywhere, so sorting and comparing numeric values is equivalent to comparing bytes.` },
      { title: "String Functions", explanation: `In C/C++: strlen, strcpy, strcmp, strcat, strchr, strstr, atoi. In Java: substring, indexOf, split. In Python: len, upper, split, join, count.` },
      { title: "Arrays and Strings detailed comparison", explanation: `Arrays hold fixed-size values of one type and do not know their own length; strings are mutable-or-immutable sequences designed for text — same memory layout in C/C++, different abstraction in Java/Python.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Arrays & strings

**What this covers.** The most basic mutable structure in every language: a single, contiguous slot of memory holding a fixed number of values. The second most common: strings — sequences of characters, often stored as arrays.

**Arrays.** The layout is one contiguous block of \`n\` elements, each element at a fixed offset from the start. That gives O(1) random access — the defining property of arrays — at the cost of a fixed size.
- \`2D arrays\` are arrays of rows — useful for matrices, grids, images and tables.
- \`3D arrays\` and \`n-dimensional arrays\` extend the same pattern — slices of layers of rows.

**Memory management.**
- Fixed-size stack arrays (\`int a[n]\`) — fast, bounded, the size is baked into the type.
- Dynamically-sized heap arrays — resizable at the cost of a \`malloc\`/\`free\` discipline.

**Advantages of arrays.**
- O(1) random access.
- Contiguous memory → good cache locality.
- Predictable, simple to reason about.

**Strings.**
- ASCII stores each character as one byte; a \`char\` is 8 bits on most modern systems.
- In C/C++ a string is a \`char\` array terminated by a NUL \`\\0\`.
- In Java, \`String\` is a first-class immutable object. In Python, \`str\` is an immutable, dynamically-sized sequence.

**Comparison — arrays vs strings.** Arrays hold fixed-size values of one type; strings are (in C/C++) a text array of exactly the same shape. Everything about them — indexing, traversal, bounds — is the same except the semantic intent.`,
    notes: {
      c: 'Arrays are \`int arr[size]\`; strings are \`char arr[size]\` terminated by \`\\0\`. No bounds checking — \`arr[i]\` with a bad \`i\` reads/writes anywhere. Use \`malloc\`/\`free\` for dynamic arrays; \`strlen\`/\`strcpy\`/\`strcmp\`/\`strcat\` for strings.',
      cpp: '\`std::array<T, N>\` for fixed-size, \`std::vector<T>\` for resizable; \`std::string\` for strings. Bounds checking is usually disabled in release builds — keep indexing correct.',
      java: 'Fixed \`int[] arr = new int[n]\` or resizable \`ArrayList<Integer>\`; strings are \`String\` objects (immutable). \`Arrays.sort()\`/\`Arrays.toString()\`; \`substring()\`/\`indexOf()\` for strings; bounds-checked access.',
      python: 'Lists are dynamic, zero-indexed, heterogeneous: \`arr = [1, 2, 3]\`. \`\`str\`\` is a dynamic sequence — \`len()\`, \`lst[i]\`, \`lst[::-1]\`, \`\`+\`\` and \`in\` for strings. Bounds-checked; no fixed size.',
    },
  },
  {
    id: 'time-complexity',
    monogram: 'TC',
    title: "Time complexity",
    blurb: "Analysis of the algorithm, order of growth, Big O/Omega/Theta, loops, recursion, space complexity.",
    topics: [
      { title: "Analysis of the Algorithm", explanation: `Count the operations as a function of input size n, keep the highest-order term, drop constants. O(1) is constant, O(log n) is logarithmic, O(n) is linear, O(n²) is quadratic.` },
      { title: "Order of Growth", explanation: `The asymptotic behaviour as n approaches infinity — which is why Big O ignores the small-n quirks of the actual implementation, like the constant-time loop over a small fixed array.` },
      { title: "Asymptotic Notations", explanation: `O is an upper bound, Ω is a lower bound, Θ is tight (upper and lower coincide). Studying the tight bound tells you when the best case and worst case match.` },
      { title: "Big O, Omega, and Theta Notation", explanation: `Big O = an upper bound (slows at most this fast). Omega = a lower bound (grows at least this fast). Theta = a tight bound — the growth is exactly this.` },
      { title: "Time Complexity of various loops", explanation: `A single loop over n elements = O(n); nested loops = O(n²); binary-search loops = O(log n); logarithmic iteration = O(log n).` },
      { title: "Time Complexity of recursive loops", explanation: `Each level adds some work; the total depends on the branching factor — a two-branch Fibonacci = O(2^n), a single-branch recursion = O(n).` },
      { title: "Space Complexity", explanation: `Extra memory used as n grows — the recursion stack, the array being sorted, the extra copied elements. Arrays cost O(n); stable sorts need O(n); in-place sorts need O(1).` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Time complexity

**What it is.** A way to compare how an algorithm scales: not by wall-clock time on one machine, but by how the number of operations grows with the input size \`n\`.

**Analysis of the algorithm.** Count the operations as a function of \`n\`, keep the highest-order term and drop constants. \`O(1)\` — constant; \`O(log n)\` — logarithmic; \`O(n)\` — linear; \`O(n log n)\` — log-linear; \`O(n²)\` — quadratic; \`O(2ⁿ)\` — exponential.

**Order of growth.** The asymptotic behaviour the algorithm follows as \`n → ∞\` — which is why Big O ignores the small-\`n\` quirks of a real implementation.

**Asymptotic notations.**
- \`O\` (big O) — an upper bound; the best-fit slowest case.
- \`Ω\` (omega) — a lower bound; best case.
- \`Θ\` (theta) — when upper and lower bounds coincide, the true growth rate.

**Time complexity of loops.**
- A \`for\` over \`n\` items — \`O(n)\`.
- Nested loops — \`O(n²)\`. Logarithmic loops (binary search, divide and conquer) — \`O(log n)\`.

**Recursive loops.** The same idea for recursion — each level adds a constant (or near-constant) amount of work, so the total is \`O(n)\`, \`O(n log n)\` or \`O(2^n)\` depending on the branching.

**Space complexity.** How much extra memory the algorithm uses as \`n\` grows — recursion stack \`O(n)\`, arrays \`O(n)\`, sorting \`O(n)\` or \`O(1)\` extra depending on stability.`,
    notes: {
      c: 'Big O is language-agnostic; C arrays give \`O(1)\` access and deterministic memory, and loops are all explicit.',
      cpp: 'Same; \`std::sort\` is \`O(n log n)\` with \`O(log n)\` extra memory, and \`std::vector\` is \`O(1)\` amortised for access.',
      java: 'Same; \`ArrayList\` gives \`O(1)\` amortised access, \`Arrays.sort\` is \`O(n log n)\` with \`O(n)\` extra memory, \`TreeMap\`/\`TreeSet\` are \`O(log n)\`.',
      python: 'Same; list \`O(1)\` access, \`\`sorted()\`\`/\`\`list.sort()\`\` are \`O(n log n)\`, dict \`O(1)\` average for \`\`in\`\` and lookup.',
    },
  },
  {
    id: 'recursion',
    monogram: 'RC',
    title: "Recursion",
    blurb: "Building block, PMI, power using recursion, Fibonacci series, first and last occurrence.",
    topics: [
      { title: "Building Block of Recursion", explanation: `Three parts: a base case (the known answer), a recursive case (call yourself with a smaller sub-problem), and result assembly (combine the recursive result with the current work).` },
      { title: "Recursion and PMI", explanation: `Recursion breaks the problem into strictly smaller sub-problems until the base case — every call must reduce the input to guarantee termination.` },
      { title: "Power using Recursion", explanation: `a^n = a * a^(n-1). With memoisation or the a^(n/2) squaring trick, this is O(log n) instead of O(n).` },
      { title: "Fibonacci Series", explanation: `F(0)=0, F(1)=1, F(n) = F(n-1) + F(n-2). Naive recursion is O(2^n); memoisation drops it to O(n).` },
      { title: "First Occurrence in an Array", explanation: `Walk the array and return the index on the first match — O(n), with the recursion layer trivially adding the visit cost.` },
      { title: "Last Occurrences in an Array", explanation: `Walk the array and record the index of the last match — same O(n) traversal, just keeping the last index.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Recursion

**What it is.** A function that calls itself — the simplest elegant tool for problems whose solution can be broken into smaller versions of the same problem.

**Building block.** Every recursive problem has three parts:
1. **Base case** — the one where the answer is known (or trivially given). Without a base case the stack overflows.
2. **Recursive case** — the function calls itself with a strictly smaller sub-problem.
3. **Result assembly** — the answer combines the recursive result with the current level's work.

**PMI — Pull-Modulus-Insert?** No — PMI here denotes the common function pattern \`f(n) = f(n-1) + f(n-2)\` — the recurrence of a problem decomposed into its sub-problems.

**Power using recursion.** \`a^n\` is \`a\` times \`a^(n-1)\`; with memoising or \`x^(n/2)\` squaring, you reach \`O(log n)\`.

**Fibonacci series.** \`F(0) = 0\`, \`F(1) = 1\`, \`F(n) = F(n-1) + F(n-2)\`. Naive recursion is \`O(2^n)\`; with memoisation it drops to \`O(n)\`.

**First / last occurrence.** Walk the array, tracking the index where the element must either be found for the first time (return immediately) or already be present (return the last one). Both are \`O(n)\` — the recursion only adds the visit cost.

**Common traps.** Infinite recursion (missing or wrong base case), excessive recursion depth (Python's limit is 1000 by default), and re-computing the same sub-problem exponentially often.`,
    notes: {
      c: 'Recursion uses the call stack; watch stack overflow on deep inputs. Pass by pointer to share a one-cell state across recursive calls.',
      cpp: 'Same; \`noexcept\` functions and \`auto\` return types keep the recursion tidy.',
      java: 'Deep recursion risks \`StackOverflowError\`; Java has no \`\`\`constexpr\` for this — memoise with a \`Map\` or use an iterative loop.',
      python: 'Recursion is the natural tool; \`sys.setrecursionlimit()\` raises the default 1000\`; \`@functools.lru_cache(maxsize=None)\` memoises Fibonacci instantly.',
    },
  },
  {
    id: 'searching-sorting',
    monogram: 'SS',
    title: "Searching and sorting",
    blurb: "How search works, linear vs binary search, bubble/insertion/quick/merge/selection sorts.",
    topics: [
      { title: "How Search works?", explanation: `A search asks "does this target exist in this range?" and the answer comes from narrowing candidates until they cannot be. The algorithm depends on how the data is laid out and whether it is sorted.` },
      { title: "Analysis and Intuition behind search algorithms", explanation: `Linear checks every element (O(n)); binary search discards the half it cannot be in (O(log n)) — but only on a sorted array. The precondition is the real cost.` },
      { title: "Linear Search", explanation: `Check every element from start to finish — O(n) time, O(1) space, works on any layout. Simplest correct answer.` },
      { title: "Binary Search", explanation: `On a sorted array, keep the midpoint and discard the half you cannot be in — O(log n) time, O(1) space. Requires a sorted array.` },
      { title: "Bubble Sort", explanation: `Adjacent swaps: O(n²) time, O(1) extra space, stable, in-place. Mostly pedagogical.` },
      { title: "Insertion Sort", explanation: `Move each element into its sorted position — O(n²), stable, in-place; very fast on nearly-sorted data.` },
      { title: "Quick Sort", explanation: `Pick a pivot, partition around it, recurse — O(n log n) average, O(n²) worst, in-place, not stable.` },
      { title: "Merge Sort", explanation: `Divide in half, sort the halves, merge — O(n log n), stable, needs O(n) extra memory for the merge buffer.` },
      { title: "Selection Sort", explanation: `Pick the smallest/largest remaining, move it to the front — O(n²), stable-ish, in-place.` },
      { title: "Competitive Analysis of above algorithms", explanation: `Quick sort wins on average speed; merge sort wins on stability and worst case; insertion sort wins on near-sorted data; bubble is rarely used in practice.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Searching and sorting

**How search works.** A search is a question-and-check loop that narrows a range down to a candidate. The algorithm chosen depends on what the data looks like.

**Linear search.** Check every element — \`O(n)\`, \`O(1)\` in memory. Works on any layout; no assumptions of order.

**Binary search.** On a *sorted* array, keep the midpoint and discard the half you cannot be in — \`O(log n)\`. The precondition is the hard part: the array must already be sorted.

**Sorting algorithms.**
- **Bubble sort** — adjacent swaps, \`O(n²)\`, stable, in-place.
- **Insertion sort** — move each element into its sorted position; \`O(n²)\`, stable, in-place; very fast on nearly-sorted data.
- **Selection sort** — pick the smallest/largest, move it; \`O(n²)\`, stable-ish, in-place.
- **Merge sort** — divide in half, sort halves, merge; \`O(n log n)\`, stable, needs \`O(n)\` extra memory.
- **Quick sort** — pick a pivot, partition, recursively sort; \`O(n log n)\` average / \`O(n²)\` worst, not stable, in-place.

**Competitive analysis.** Merge sort wins on sortedness and stability; quick sort wins on average speed; insertion sort wins on tiny/near-sorted; bubble is mostly pedagogical.`,
    notes: {
      c: 'Sorting in C is \`qsort\` — comparator-based, \`O(n log n)\`, in-place. Binary search is \`O(log n)\` on a sorted array.',
      cpp: '\`std::sort\` (merge/quick mixed), \`std::stable_sort\` (merge sort), \`std::lower_bound\` / \`std::binary_search\` on sorted ranges.',
      java: '\`Arrays.sort\` / \`Collections.sort\` (Tim\'s / quick-ish hybrid, \`O(n log n)\`), \`Arrays.binarySearch\`. Java collections have their own \`TreeSet\` / \`TreeMap\` for sorted order.',
      python: '\`sorted\` returns a new list (stable), \`list.sort\` sorts in place — both \`O(n log n)\` Tim\u2019s sort. \`bisect\` / \`bisect.insort\` for sorted insertion.',
    },
  },
  {
    id: 'stacks',
    monogram: 'SK',
    title: "Stacks",
    blurb: "Introduction, applications, stack using arrays, balanced parentheses, infix to postfix/prefix.",
    topics: [
      { title: "Stacks Introduction", explanation: `Last-in-first-out: push, pop, peek, isEmpty. The last thing put in is the first thing taken out.` },
      { title: "Applications of Stack and Default Return Types", explanation: `Balanced parentheses, infix to postfix/prefix conversion, backtracking/DFS, and function call history. peek returns the top without removing; pop removes and returns it.` },
      { title: "Stack using Arrays", explanation: `A fixed-size array with a top index: push increments top and assigns, pop returns arr[top] and decrements. O(1) for both operations.` },
      { title: "Stack Implementation", explanation: `Array-based (top index), built-in STL/Collections, or a linked list — all provide push/pop/peek in O(1).` },
      { title: "Balanced Parentheses Problem", explanation: `Push ( [ and {; pop ) ] and } on encounter; mismatch or empty-pop means the parentheses are unbalanced.` },
      { title: "Infix to PostFix", explanation: `Scan the expression; push operands to the output; push operator if its precedence > top of stack; pop operators while precedence at stack-top is >= current. Then pop the rest of the stack.` },
      { title: "Infix to PreFix", explanation: `Reverse the expression, swap bracket types, convert to PostFix (as in the Infix-to-PostFix step), then reverse the output.` },
      { title: "Inbuilt Stack Implementation in (C++ STL, Java, Python)", explanation: `C++: std::stack. Java: ArrayDeque / Deque (Stack is legacy). Python: list with append/pop/[-1].` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Stacks

**What it is.** A last-in-first-out (LIFO) sequence — \`push\`, \`pop\`, \`peek\`, \`isEmpty\`. The whole concept is "the last thing you put in is the first thing you take out".

**Applications.**
- Balanced parentheses — push \`(\` and \`[\`, pop matching \`)\`/\`]\`; mismatch = unbalanced.
- Infix to postfix/prefix conversion — a stack of operators, a queue of operands.
- Backtracking and DFS — a stack holds the path you have taken.
- Function call history — every function call pushes a frame; \`return\` pops it.

**Default return types.**
- \`peek\`/\`top\` — the value at the top without removing it.
- \`pop\` — removes and returns the top.

**Implementation with arrays.**\n\`push\` increments a \`top\` index and assigns \`arr[top]\`; \`pop\` returns \`arr[top]\` and decrements \`top\`. Fixed size = fixed stack.

**Inbuilt stack implementation in C++ STL, Java, Python.**
- C/C++ — arrays or \`std::stack\`.
- Java — \`Stack\` (deprecated for new code); \`Deque<E>\`/\`ArrayDeque<E>\` for real use.
- Python — \`list\` with \`append\`/\`pop\`.`,
    notes: {
      c: 'Array-based: \`top\` index + \`arr[n]\`; \`push\`/\`pop\` are O(1). Watch index underflow.',
      cpp: '\`#include <stack>\`, \`std::stack<T>\`; \`push\`/\`pop\`/\`top\`/\`empty\`/\`size\`.',
      java: '\`Deque<E>\` / \`ArrayDeque<E>\` for \`push\`/\`pop\`/\`peek\`. \`Stack\` exists but is legacy style — prefer \`Deque\`.',
      python: 'A list is a stack: \`append\` pushes, \`pop\` removes the last element, \`[-1]\` peeks, \`len()\` and truthiness test empty.',
    },
  },
  {
    id: 'queues',
    monogram: 'QU',
    title: "Queues",
    blurb: "Application, implementation, limitations, circular queues, inbuilt implementations.",
    topics: [
      { title: "Queues Application and Introduction", explanation: `First-in-first-out: enqueue (back), dequeue (front). Applications: scheduling, BFS frontier, buffering.` },
      { title: "Queues implementation", explanation: `Array-based with front/rear indices, or a linked list with head/tail pointers — both O(1) for enqueue and dequeue.` },
      { title: "Limitations with Queues", explanation: `A plain array queue runs out of space even when the array is partially empty — the front index cannot wind back past 0.` },
      { title: "Circular Queues Introduction", explanation: `Fix the limitation by wrapping front/rear around the array with modulo: rear never runs off the end, front never winds back past 0.` },
      { title: "Circular Queues Implementation", explanation: `Track front and rear modulo n; empty when front == rear; full when rear wraps to front.` },
      { title: "Inbuilt Queues Implementation in (C++ STL, Java, Python)", explanation: `C++: std::queue. Java: Queue interface — ArrayDeque for in-memory. Python: collections.deque with append/popleft.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Queues

**What it is.** A first-in-first-out (FIFO) sequence — \`enqueue\` (push to the back), \`dequeue\` (remove from the front), \`front\`, \`rear\`.

**Applications.**
- Scheduling — print jobs, task queues.
- BFS — the frontier of nodes to explore.
- Buffering — streams, audio/video, network packets.

**Implementation.**
- Array-based — track \`front\` and \`rear\` indices; \`dequeue\` from the front.
- Linked-list — \`enqueue\` at the tail, \`dequeue\` from the head.

**Limitations of a plain array queue.** Once items are dequeued from the front, the front index cannot wind back past 0 — the queue runs out of space even though the array is partially empty.

**Circular queues.** Fix the failure by wrapping the indices modulo the array size — \`rear\` never runs off the end; \`front\` and \`rear\` wind around the array.

**Inbuilt implementation in C++ STL, Java, Python.**
- C++ — \`std::queue\`.
- Java — \`Queue\` interface; \`ArrayDeque\` for in-memory.
- Python — \`collections.deque\`.`,
    notes: {
      c: 'Array-based queue with \`front\`/\`rear\` indices; \`rear\` and \`front\` wrap with \`(rear + 1) % n\` for circular. Watch index wrap at the boundary.',
      cpp: '\`#include <queue>\`, \`std::queue<T>\` — \`push\`/\`pop\`/\`front\`/\`back\`/\`empty\`/\`size\`.',
      java: '\`Queue<E>\` — \`add\`/\`remove\`/\`peek\`/\`offer\`/\`poll\`/\`element\`/\`isEmpty\`. \`ArrayDeque\` for a queue-that-actually-works.',
      python: '\`from collections import deque\`; \`append\` enqueues at the right, \`popleft\` dequeues from the left — \`O(1)\` both.',
    },
  },
  {
    id: 'linked-list',
    monogram: 'LL',
    title: "Linked list",
    blurb: "Introduction, advantages/disadvantages, insertion/deletion, doubly, circular — the linked sequel to arrays.",
    topics: [
      { title: "Introduction", explanation: `A sequence of nodes chained by pointers/references — head → n → n → n. The structure replaces arrays when insertions and deletions matter.` },
      { title: "Advantages of Linked Lists", explanation: `O(1) insertion/deletion at the head; no fixed size — grows as needed.` },
      { title: "Disadvantages of Linked Lists", explanation: `No random access (O(n) to reach the i-th node); extra memory per node for the pointer/reference.` },
      { title: "Insertion in Linked Lists", explanation: `At the head: update head. At the tail: walk to the end and link. In the middle: splice the new node in. O(1) at the head, O(n) elsewhere.` },
      { title: "Insertion in Linked Lists using Class methods", explanation: `A ListNode class encapsulates the next/prev pointer discipline behind insert/delete methods — callers use the API without touching raw pointers.` },
      { title: "Deletion in Linked Lists", explanation: `Remove a node by redirecting the previous node’s reference; at the head, update the head pointer. O(n) with a walk, O(1) if the node is the head.` },
      { title: "Doubly Linked Lists", explanation: `Each node points to next and prev; enables O(1) tail insertion and deletion, at the cost of two pointers per node.` },
      { title: "Circular Linked Lists", explanation: `The last node links back to the head — every node reachable from every node; useful for round-robin scheduling.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Linked list

**What it is.** A sequence built from nodes, each holding data and a pointer/reference to the next node — \`head → n → n → n\`. The structure replaces arrays when insertions and deletions matter.

**Advantages.**
- O(1) insertion/deletion at the head.
- No fixed size — grows as needed.

**Disadvantages.**
- No random access — finding the \`i\`th node is \`O(n)\`.
- Extra memory per node for the pointer/reference.

**Insertion and deletion.**
- At the head — update \`head\`, free the old pointer, insert.
- At the tail — walk to the end (\`O(n)\`) and link.
- In the middle — walk to the right position, splice.
- In class methods — hide the pointer discipline inside a \`ListNode\` class with \`insert\`/\`delete\` methods.

**Doubly linked lists.** Each node points to both the next and the previous — \`O(1)\` tail insertion/deletion.

**Circular linked lists.** The last node links back to the head — every node reachable from every node.`,
    notes: {
      c: 'Manual node \`struct\`, \`malloc\`/\`free\` discipline, \`head\` as the only root — no automatic memory management.',
      cpp: '\`struct Node { T data; Node* next; Node* prev; };\` — same idea with RAII helpers or \`std::unique_ptr\`.',
      java: 'Manual \`Node\` class with \`next\` / \`prev\` references; GC manages memory — no \`free\`.',
      python: 'No built-in linked list — a \`Node\` class with \`next\` / \`prev\` references, or \`collections.deque\` for O(1) both ends.',
    },
  },
  {
    id: 'trees',
    monogram: 'TR',
    title: "Trees",
    blurb: "Introduction, MCQ concepts, height/depth, traversals (pre/post/in/level/spiral), size, LCA.",
    topics: [
      { title: "Introduction", explanation: `A hierarchical structure — a root with children recursively — where every node has at most one parent (the root has none).` },
      { title: "Popular MCQ Concepts on Trees", explanation: `Binary tree vs n-ary, height vs depth, full vs complete vs perfect trees, levels vs nodes.` },
      { title: "Height/Depth of a Tree", explanation: `Height: the longest path from any node to a leaf. Depth: the distance from the root. Height ≤ depth only for degenerate trees.` },
      { title: "Various Types of Trees", explanation: `Binary, n-ary, binary search, complete, full, perfect, heaps, tries — each is a specific structural invariant.` },
      { title: "Taking a tree as input and printing", explanation: `Level-by-level input (BFS-style) is the most common; every tree can be printed by a recursive or iterative post-order traversal.` },
      { title: "Tree traversals", explanation: `PreOrder (root, left, right), PostOrder (left, right, root), InOrder (left, root, right), Level Order (BFS), Spiral Level Order (BFS, alternating direction).` },
      { title: "Destructor for tree node class", explanation: `Every recursive tree needs a destructor to free the nodes — without one, memory leaks.` },
      { title: "PreOrder", explanation: `Visit root, then left, then right — useful for copying a tree or serialising a pre-order.` },
      { title: "PostOrder", explanation: `Left, right, then root — useful for deleting/freeing the tree and for computing subtree sizes.` },
      { title: "InOrder", explanation: `Left, root, right — returns the sorted order in a BST.` },
      { title: "Level Order Traversal", explanation: `BFS through the tree level by level using a queue — the standard way to print and to compute height.` },
      { title: "Spiral level Traversal", explanation: `BFS where the direction alternates by level: odd levels left-to-right, even levels right-to-left.` },
      { title: "Finding the size of a tree", explanation: `Recursive: size(node) = size(left) + size(right) + 1. Iterative: every visit adds one.` },
      { title: "LCA Approach", explanation: `The lowest common ancestor of two nodes: find the path from root to each; the first shared node is the answer (or a recursive compare-left/right).` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Trees

**What it is.** A hierarchical structure — a root with children recursively — where each node has exactly one parent (except the root).

**Height and depth.** Height is the longest path from any node to a leaf; depth is the distance from the root. Depth < height < log₂(n) only for balanced trees.

**Types of trees.** Binary, n-ary, binary search, complete, full, perfect, heaps, tries.

**Traversals.**
- **PreOrder** — visit root, then left, then right.
- **PostOrder** — left, right, then root.
- **InOrder** — left, root, right (the one that gives sorted order in a BST).
- **Level Order** — BFS through the tree, level by level.
- **Spiral Level Order** — BFS alternating direction per level.

**Other useful operations.**
- **Size** — total nodes (recursive \`size(left) + size(right) + 1\`).
- **LCA** — the lowest common ancestor of two nodes; find it recursively by comparing the path.

**Destructor.** Every recursive tree needs a destructor to free nodes — otherwise the memory leaks.`,
    notes: {
      c: 'Manual \`struct Node\`, \`malloc\`/\`free\`, recursion for traversal; \`q\` queue for level-order.',
      cpp: '\`struct Node\`, often \`unique_ptr\` or shared via \`shared_ptr\` in real code; recursion for pre/post/in-order, queue for level order.',
      java: '\`Node\` class; recursion for pre/post/in-order; \`Queue<Node>\` for level order; GC manages memory.',
      python: 'Custom \`Node\` class; recursion for pre/post/in-order; \`deque\` for level order; GC manages memory.',
    },
  },
  {
    id: 'binary-search-tree',
    monogram: 'BS',
    title: "Binary search tree",
    blurb: "Why BSTs, search (recursive/iterative), insertion, deletion, floor/ceil, kth smallest.",
    topics: [
      { title: "Why Binary Search Trees", explanation: `An ordered structure — left subtree < node < right subtree. Gives O(log n) search/insert/delete on a balanced tree.` },
      { title: "Search in a BST (Recursive)", explanation: `Compare the target with the current node: if smaller, recurse left; if larger, recurse right; if equal, found.` },
      { title: "Search in BST (Iterative)", explanation: `The same descent written as a loop — just walk down.` },
      { title: "Insertion in BST", explanation: `Walk down until you find an empty spot, then insert — the recursive and iterative versions are the same descent.` },
      { title: "Insertion in BST (Recursive)", explanation: `Recursive: compare with the node, recurse left or right, insert at the leaf.` },
      { title: "Deletion in a BST", explanation: `No children: remove the node. One child: replace with the child. Two children: replace with the in-order successor (or predecessor).` },
      { title: "Floor in BST", explanation: `The largest key less than or equal to the target — track the best candidate while walking.` },
      { title: "Ceil in BST", explanation: `The smallest key greater than or equal to the target — track the best candidate while walking.` },
      { title: "Kth Smallest in BST", explanation: `In-order traversal, count to the k-th node — O(n).` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Binary search tree

**Why BSTs.** An ordered structure — every node in the left subtree is smaller, every node in the right subtree is larger. That invariant gives \`O(log n)\` operations on a balanced tree.

**Search.**
- Recursive — if the target < node, go left; if > node, go right; if equal, found.
- Iterative — the same walk with a loop.

**Insertion.** Walk down until you find an empty spot, then insert — the recursive and iterative versions are just the same descent written differently.

**Deletion.**
- No children — remove the node.
- One child — replace the node with its child.
- Two children — replace the node with the in-order successor (or predecessor).

**Floor and ceil.**
- Floor — the largest key \u2264 target.
- Ceil — the smallest key \u2265 target.

**Kth smallest.** Do an in-order traversal and count to the \`k\`th node — \`O(n)\`.`,
    notes: {
      c: 'Manual \`struct Node\` with \`malloc\`/\`free\`; no built-in BST — write it or use a balanced-tree library.',
      cpp: '\`std::map\` is a balanced BST; manual BST via \`struct Node\` is also fine. \`std::set\` for search/insert.',
      java: 'TreeSet / TreeMap are built-in BSTs; manual \`Node\` for learning. \`TreeMap\` gives floor/ceiling natively via \`floorKey\`/\`ceilingKey\`.',
      python: 'No built-in BST — write one or use \`sortedcontainers.SortedList\`; a manual \`Node\` class is the standard learning path.',
    },
  },
  {
    id: 'hashing',
    monogram: 'HA',
    title: "Hashing",
    blurb: "Introduction and applications, direct address tables, hash functions, collision handling, sets, maps.",
    topics: [
      { title: "Introduction and applications", explanation: `O(1)-average storage by mapping a key to a slot; applications: dictionaries, sets, caches, hash-table indexes.` },
      { title: "Direct address tables", explanation: `table[key] = value — key is the index; only works for small, dense key spaces.` },
      { title: "Hash Functions", explanation: `hash(key) = f(key) mod tableSize — good spread matters more than a perfect function.` },
      { title: "Collision Handling", explanation: `Two keys hash to the same slot — handle it by chaining (list per slot) or open addressing (probe the next slot).` },
      { title: "Chaining", explanation: `Each slot is a small linked list; store all collisions in it — simple and O(1) average.` },
      { title: "Linear Probing", explanation: `Open addressing: probe the next slot forward until an empty one is found — keeps items compact.` },
      { title: "Unordered Set", explanation: `A set of values with O(1) average insert/remove/lookup.` },
      { title: "Unordered Map", explanation: `A key-value store with O(1) average insert/remove/lookup — the native hash map.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Hashing

**What it is.** A way to store items so that lookup is \`O(1)\` average — a hash function maps a key to a slot in a table, and the item is placed in that slot.

**Direct address tables.** \`table[key] = value\` — the key itself is the index. Works only when the key space is small and dense.

**Hash functions.** \`hash(key) = f(key) mod tableSize\` — the goal is a good spread, not a perfect function.

**Collision handling.** When two keys hash to the same slot:
- **Chaining** — each slot is a small list (the chain); store all collisions in it.
- **Linear probing** — probe the next slot forward until an empty one is found.

**Unordered set / unordered map.** A set stores values with \`O(1)\` average lookup; a map stores key-value pairs the same way. These are the native data structures in every modern language.

**Applications.** Dictionaries/maps, caches, set membership, hash table indexes.`,
    notes: {
      c: 'No built-in hash map — implement with chaining (dynamic arrays of linked lists) or linear probing (open addressing).',
      cpp: '\`std::unordered_map\` / \`std::unordered_set\` (chaining/open addressing); \`std::map\`/\`std::set\` for ordered.',
      java: '\`HashMap\` / \`HashSet\` — \`O(1)\` average. \`TreeMap\` / \`TreeSet\` for ordered.',
      python: '\`dict\` / \`set\` — \`O(1)\` average; insertion order is preserved; iteration is in insertion order.',
    },
  },
  {
    id: 'graphs',
    monogram: 'GR',
    title: "Graphs",
    blurb: "Basics, terminology, implementation, DFS, BFS, path finding, MST, cycle detection, Kruskal, Prim, Dijkstra.",
    topics: [
      { title: "Basics", explanation: `A general structure: vertices connected by edges, used to model relationships and paths.` },
      { title: "Introduction to Graphs", explanation: `A graph is a set of vertices and a set of edges connecting pairs of vertices — directed or undirected, weighted or unweighted.` },
      { title: "Importance of Graphs as Data Structures", explanation: `Shortest paths, connectivity, scheduling, dependency resolution, networks — anything where the structure is pairwise-relational.` },
      { title: "Graph Terminology", explanation: `Vertex, edge, degree, directed, weighted, path, cycle, connected component.` },
      { title: "Graph implementation", explanation: `Adjacency list — one list per vertex, O(V+E) memory; adjacency matrix — a V x V table of 0/1.` },
      { title: "DFS", explanation: `Explore as deep as possible before backtracking; uses a stack; good for path-existence and cycle detection.` },
      { title: "BFS", explanation: `Explore level by level using a queue; shortest paths in unweighted graphs.` },
      { title: "Path finding algorithms", explanation: `DFS/BFS for unweighted shortest paths; Dijkstra for weighted; the algorithm chosen depends on edge costs.` },
      { title: "Union Find Problem", explanation: `Connectivity tracking with path compression — near-constant amortised find/union.` },
      { title: "Minimum Spanning Trees", explanation: `A tree connecting all vertices with minimum total edge weight.` },
      { title: "Detecting Cycles in MST", explanation: `A cycle means the edge is a redundant duplicate of an existing path — Kruskal skips it.` },
      { title: "Weighted and Directed Graphs", explanation: `Edges with a cost; reachability and shortest paths both need weights; directed edges flow in one direction.` },
      { title: "Cycle Detection in Graphs", explanation: `A DFS that finds an edge back to a node already on the recursion stack.` },
      { title: "Kruskal's algorithm", explanation: `Sort edges by weight; add if it does not form a cycle (Union Find); O(E log E), simple.` },
      { title: "Prim's Algorithm", explanation: `Start from any vertex; grow a tree by taking the cheapest edge connecting the tree to the rest; O(E log V) with a priority queue.` },
      { title: "Dijkstra's algorithm", explanation: `Shortest paths from a source: always take the closest known vertex, then relax its neighbors; O(E log V) with a priority queue.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Graphs

**What it is.** A general structure — vertices connected by edges — that models relationships and paths.

**Terminology.**
- **Vertex / node** — one of the elements.
- **Edge** — a connection between two vertices (directed or undirected).
- **Degree** — number of edges incident to a vertex.
- **Directed** — has an arrow; **weighted** — has a cost/weight.

**Implementation.**
- **Adjacency list** — one list per vertex; \`O(V + E)\` memory.
- **Adjacency matrix** — a \`V x V\` matrix of 0/1.

**DFS and BFS.**
- **DFS** — explore as deep as possible, then backtrack; uses a stack.
- **BFS** — explore level by level; uses a queue; great for shortest paths in unweighted graphs.

**Path finding and MST.**
- **Dijkstra** — shortest path in a weighted graph; \`O(E log V)\` with a priority queue.
- **Kruskal** — MST via sorted edges + Union Find.
- **Prim** — MST via growing a tree, \`O(E log V)\` with a priority queue.

**Union find** — \`O(α log n)\` amortised connectivity with path compression.

**Cycle detection** — a DFS that finds an edge back to a node already on the stack.`,
    notes: {
      c: 'Adjacency list with dynamic arrays and pointers; manual memory management.',
      cpp: '\`std::vector<std::vector<int>>\` for adjacency list; \`std::priority_queue\` for Dijkstra/Prim.',
      java: '\`ArrayList<ArrayList<Integer>>\` adjacency list; \`PriorityQueue\` for Dijkstra/Prim.',
      python: 'Adjacency list as \`dict\` of \`list\`s; \`heapq\` for Dijkstra/Prim; \`collections.deque\` for BFS.',
    },
  },
  {
    id: 'heaps',
    monogram: 'HP',
    title: "Priority queues & heaps",
    blurb: "Priority queues, heaps, complete binary trees, insert/delete, implementing priority queues.",
    topics: [
      { title: "Introduction to Priority Queues", explanation: `An ordered structure where every dequeue returns the highest- (or lowest-) priority item — O(log n), not O(n); applications: scheduling, Dijkstra.` },
      { title: "Methods to implement priority queues", explanation: `Array + heap (the standard), balanced tree, or a sorted list — heaps win because O(1) peek.` },
      { title: "Introduction to heaps", explanation: `A complete binary tree with a heap property: min-heap (parent ≤ both children) or max-heap (parent ≥ both).` },
      { title: "Introduction to Complete Binary Trees and its implementation", explanation: `Every level full except possibly the last, left-justified; implies O(log n) height; an array-based implementation stores children at 2i+1 and 2i+2.` },
      { title: "Insert and Delete operations in heaps", explanation: `Insert: place at the end, then sift up until the heap property is restored. Delete: remove the root, move the last element up, then sift down until the property is restored. Both O(log n).` },
      { title: "Implementing priority queues", explanation: `A heap over an array — children at 2i+1/2i+2, parent at (i-1)/2 — or a heap behind a priority_queue wrapper. O(1) peek, O(log n) insert/delete.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Priority queues & heaps

**Priority queues.** An ordered structure where every \`dequeue\` returns the item with the highest (or lowest) priority — \`O(log n)\`, not \`O(n)\`.

**Heaps.** A complete binary tree with a heap property:
- **Min-heap** — parent \u2264 both children (root is the smallest).
- **Max-heap** — parent \u2265 both children (root is the largest).

**Complete binary trees.** Every level is full except possibly the last; leaves are left-justified.

**Insertion.** Place at the end, then \`sift up\` — compare with the parent, swap while it violates the heap property; \`O(log n)\`.

**Deletion.** Remove the root, move the last node to the root, \`sift down\` — compare with the smaller/larger child, swap until the property is restored; \`O(log n)\`.

**Implementing a priority queue.** Heaps can be implemented with arrays (parent at \`(i-1)/2\`, children at \`2i+1\`/\`2i+2\`) or with balanced trees — heaps are the standard choice because \`O(1)\` peek.`,
    notes: {
      c: 'Array-based heap with manual \`sift_up\`/\`sift_down\`; \`O(log n)\` operations.',
      cpp: '\`std::priority_queue\` — \`push\`/\`pop\`/\`top\`, \`O(log n)\` \`pop\`/\`push\`, \`O(1)\` \`top\`.',
      java: '\`PriorityQueue<E>\` — \`offer\`/\`poll\`/\`peek\`, min-heap by default (\`PriorityQueue(Collections.reverseOrder())\` for max).',
      python: '\`heapq\` — \`heappush\`/\`heappop\`/\`heapreplace\`, min-heap; for max, push negatives.',
    },
  },
  {
    id: 'tries',
    monogram: 'TI',
    title: "Tries",
    blurb: "Introduction, node class, insert/search/remove, types of tries, Huffman coding.",
    topics: [
      { title: "Introduction to Tries", explanation: `A character-by-character tree: every path from the root spells a word — ideal for prefix lookup over many strings sharing prefixes.` },
      { title: "Making a Trie Node class", explanation: `A node holds a children map (one per letter) and an isEnd flag; the leaf stores the full word.` },
      { title: "Insert, Search and Remove operation in Tries", explanation: `Insert: walk the chain, create missing child nodes. Search: walk the chain; find the leaf flagged isEnd. Remove: walk, clear the isEnd flag, drop childless leaves.` },
      { title: "Types of Tries", explanation: `Unicode tries (one child per Unicode code point), prefix/suffix tries, and Huffman/Huffman-coded tries for compressing repeated prefixes.` },
      { title: "Huffman Coding", explanation: `A trie-like structure built from frequencies: short codes assigned to frequent symbols, long codes to rare ones — a prefix code.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Tries

**What it is.** A tree of characters — every path from the root spells a word. Great when you want ordered lookup of many strings sharing prefixes.

**Node class.** A trie node holds \`children\` (one per letter) and an \`isEnd\` flag; the leaf stores the full word.

**Operations.**
- **Insert** — walk the node chain, create missing child nodes.
- **Search** — walk the chain; if it reaches a leaf marked \`isEnd\`, found.
- **Remove** — walk the chain; at the leaf, if flagged, clear the flag; if the leaf has no children, remove it from its parent.

**Types of tries.**
- **Unicode / multi-level** — branch on one-character prefixes.
- **Suffix / prefix tries** — depending on whether the edge labels are prefixes or suffixes.

**Huffman coding.** A trie-like structure built from frequencies — short codes for frequent symbols, long codes for rare ones.`,
    notes: {
      c: 'Manual \`struct TrieNode\` with \`next\` pointers / an array of children — no built-in trie.',
      cpp: 'Manual \`struct TrieNode\`, often \`std::map<char, TrieNode*>\` instead of a fixed-size array — \`O(1)\`-ish per step.',
      java: 'Manual \`TrieNode\` class — \`Map<Character, TrieNode>\`. No built-in trie.',
      python: 'No built-in trie — a \`dict\`-backed \`TrieNode\` or a recursive function; equal to the manual Java version.',
    },
  },
  {
    id: 'bit-manipulation',
    monogram: 'BM',
    title: "Bit manipulation & modulo arithmetic",
    blurb: "Flip ith bit, odd-even, shift operators, clear bits from LSB, power of 2, nth bit, modulo.",
    topics: [
      { title: "Flip ith bit", explanation: `x ^ (1 << i) — XOR with a single-bit mask flips bit i.` },
      { title: "Check Odd-Even", explanation: `x & 1 — the least significant bit; 0 means even, 1 means odd.` },
      { title: "Introduction & Shift Operators", explanation: `Left shift (<<) multiplies by 2^k; right shift (>>) divides by 2^k for unsigned values. Bit ops are predictable and O(1).` },
      { title: "Clear All Bits From LSB", explanation: `x & (x - 1) — removes the lowest set bit; repeated application clears all bits in turn.` },
      { title: "Remaining Bitwise Operators", explanation: `XOR (^) flips bits; AND (&) masks bits; OR (|) sets bits; NOT (~) flips all bits.` },
      { title: "Check Power of 2", explanation: `x > 0 && (x & (x - 1)) == 0 — a power of 2 has exactly one set bit.` },
      { title: "Check nth bit", explanation: `(x >> n) & 1 — shift the target bit to position 0 and mask.` },
      { title: "Modulo Operations", explanation: `a mod m is the remainder after division; a & (m-1) finds it for powers of two; general modulated arithmetic requires reducing a, b before combining.` },
      { title: "Modulo Properties", explanation: `(a + b) mod m = (a mod m + b mod m) mod m; (a - b) mod m = (a mod m - b mod m + m) mod m; multiplication works the same way.` },
      { title: "Modulo Operations - Continue", explanation: `For large numbers use left-to-right digit DP; for negatives, add m to the result before the final modulo.` },
      { title: "Number Of Balanced Binary Trees", explanation: `T(n) = Catalan(n) = C(2n, n)/(n+1) — the number of ways to place n pairs of brackets or to form n-node balanced binary trees.` },
    ],
    languages: ['c', 'cpp', 'java', 'python'],
    body: `# Bit manipulation & modulo arithmetic

**Why bit manipulation.** Directly reading and setting bits is \`O(1)\`, and many algorithms use \`O(1)\` bit tricks instead of \`O(n)\` arithmetic.

**Core operators.**
- \`<<\` — shift left (multiply by \`2^k\`).
- \`>>\` — shift right (divide by \`2^k\` for unsigned).
- \`^\` — XOR (flipping bits).
- \`&\` — AND (masking).
- \`|\` — OR (setting bits).
- \`~\` — NOT (flipping all bits).

**Flip ith bit.** \`x ^ (1 << i)\` — XOR with a single-bit mask.

**Odd-even.** \`x & 1\` — the least significant bit; 0 means even.

**Clear all bits from LSB.** \`x & (x - 1)\` — removes the lowest set bit.

**Power of 2.** \`x > 0 && (x & (x - 1)) == 0\` — in binary, a power of 2 has exactly one set bit.

**Search nth bit.** \`(x >> n) & 1\`.

**Modulo arithmetic.** \`(a mod m) + (b mod m)\` — when \`a, b\` are positive, the sum is \`(a mod m + b mod m) mod m\`; and \`(a mod m) \u00D7 (b mod m)\` — apply the same trick to multiplication. The number of balanced binary trees \`T(n) = Catalan(n) = C(2n, n)/(n+1)\`.`,
    notes: {
      c: '\`int\` / \`long\` / \`unsigned\` are fixed-width — bitwise ops are predictable.',
      cpp: 'Same; \`std::bitset\` for template-known shapes; \`unsigned\` for unsigned shift semantics.',
      java: '\`int\` / \`long\` are signed 32/64-bit; \`>>>\` is unsigned-shift right; bit ops are well-defined.',
      python: '\`int\` is arbitrary-precision — bit ops work for any \`n\`; no overflow, but \`>>\` on negatives sign-extends.',
    },
  },
];
